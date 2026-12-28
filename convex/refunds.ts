import { ConvexError, v } from "convex/values"
import type { Doc } from "./_generated/dataModel"
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server"
import { assertServerSecret, audit, requireCapability } from "./lib/auth"
import { assertReason } from "./lib/nftStatus"
import { findNfts } from "./lib/nftSearch"

/** Mint fee refunds: who may ask, for what, and at most once. Building and settling happen in lib/server/refund.ts. */

const refundFor = (ctx: QueryCtx, asset: string) =>
  ctx.db.query("refunds").withIndex("by_asset", (q) => q.eq("asset", asset)).unique()

/** The amount, payer and treasury come from the recorded mint, never from the request. */
async function loadTarget(ctx: QueryCtx, sessionToken: string, asset: string) {
  const { user } = await requireCapability(ctx, sessionToken, "fee:refund")
  const mint = (await ctx.db.query("mintRecords").withIndex("by_asset", (q) => q.eq("asset", asset)).collect()).find((r) => r.status === "confirmed")
  if (!mint) throw new ConvexError("No confirmed mint was found for this NFT")
  if (mint.userId === user._id) throw new ConvexError("You cannot refund your own mint")
  return { user, mint }
}

export const target = query({
  args: { serverSecret: v.string(), sessionToken: v.string(), asset: v.string() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const { mint } = await loadTarget(ctx, args.sessionToken, args.asset)
    const r = await refundFor(ctx, args.asset)
    return {
      to: mint.wallet, treasury: mint.treasury, lamports: mint.feeLamports,
      previous: r && { status: r.status, signature: r.signature, lastValidBlockHeight: r.lastValidBlockHeight },
    }
  },
})

/** Stores the attempt before its transaction leaves the server. `previousSignature` stops two admins opening one each. */
export const open = mutation({
  args: {
    serverSecret: v.string(), sessionToken: v.string(), asset: v.string(), reasonCode: v.number(), caseRef: v.string(),
    signature: v.string(), lastValidBlockHeight: v.number(), previousSignature: v.union(v.string(), v.null()),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const { user, mint } = await loadTarget(ctx, args.sessionToken, args.asset)
    const caseRef = assertReason(args.reasonCode, args.caseRef)
    const existing = await refundFor(ctx, args.asset)
    if (existing?.status === "paid") throw new ConvexError("This fee has already been refunded")
    if ((existing?.signature ?? null) !== args.previousSignature) throw new ConvexError("Another refund for this fee was just started")
    const now = new Date().toISOString()
    const row = {
      asset: args.asset, mintRecordId: mint._id, to: mint.wallet, treasury: mint.treasury, lamports: mint.feeLamports, status: "open" as const,
      signature: args.signature, lastValidBlockHeight: args.lastValidBlockHeight, reasonCode: args.reasonCode, caseRef, requestedBy: user._id, updatedAt: now,
    }
    if (existing) await ctx.db.patch(existing._id, row)
    else await ctx.db.insert("refunds", { ...row, createdAt: now })
    await auditRefund(ctx, "refund.opened", args.asset, args.signature, mint.feeLamports, user)
  },
})

/** Called once the stored transaction is finalized. */
export const markPaid = mutation({
  args: { serverSecret: v.string(), asset: v.string(), signature: v.string() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const r = await refundFor(ctx, args.asset)
    if (!r || r.signature !== args.signature) throw new ConvexError("This transaction is not the open refund")
    if (r.status === "paid") return
    await ctx.db.patch(r._id, { status: "paid", updatedAt: new Date().toISOString() })
    await auditRefund(ctx, "refund.paid", args.asset, args.signature, r.lamports, (await ctx.db.get(r.requestedBy))!)
  },
})

const auditRefund = (ctx: MutationCtx, action: string, asset: string, txSignature: string, lamports: number, admin: Doc<"users">) =>
  audit(ctx, { actorUserId: admin._id, actor: admin.email ?? admin.walletAddress ?? admin._id, action, targetType: "asset", targetId: asset, details: { lamports }, txSignature })

export const listOpen = query({
  args: { serverSecret: v.string() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const rows = await ctx.db.query("refunds").withIndex("by_status", (q) => q.eq("status", "open")).collect()
    return rows.map(({ asset, signature, lastValidBlockHeight }) => ({ asset, signature, lastValidBlockHeight }))
  },
})

/** Paid mints and their refund state, for the admin page: the newest, or those matching a search. */
export const listFees = query({
  args: { sessionToken: v.string(), search: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireCapability(ctx, args.sessionToken, "fee:refund")
    let mints: Doc<"mintRecords">[] = []
    if (args.search?.trim()) {
      const found = await findNfts(ctx, args.search)
      for (const { asset } of [...found.clan, ...found.certificates]) {
        mints.push(...(await ctx.db.query("mintRecords").withIndex("by_asset", (q) => q.eq("asset", asset)).collect()).filter((m) => m.status === "confirmed"))
      }
    } else mints = await ctx.db.query("mintRecords").withIndex("by_status", (q) => q.eq("status", "confirmed")).order("desc").take(50)
    return Promise.all(
      mints.map(async (m) => {
        const r = await refundFor(ctx, m.asset)
        return { asset: m.asset, kind: m.kind, wallet: m.wallet, treasury: m.treasury, feeLamports: m.feeLamports, refund: r?.status ?? null, refundTx: r?.status === "paid" ? r.signature : null }
      }),
    )
  },
})
