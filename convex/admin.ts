import { v } from "convex/values"
import type { Id } from "./_generated/dataModel"
import { query } from "./_generated/server"
import { requireCapability } from "./lib/auth"
import { findNfts } from "./lib/nftSearch"
import { statusHistory } from "./lib/nftStatus"
import { activeLinkForUser } from "./wallets"

/** Every NFT an admin may act on, with its member, wallets and full history. Never public. */
export const findNftRecords = query({
  args: { sessionToken: v.string(), search: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireCapability(ctx, args.sessionToken, "clan:moderate")
    await requireCapability(ctx, args.sessionToken, "certificate:lifecycle")
    const found = await findNfts(ctx, args.search)
    const member = async (userId: Id<"users">) => {
      const u = await ctx.db.get(userId)
      return {
        name: u?.displayName ?? u?.name ?? null,
        email: u?.email ?? null,
        linkedWallet: (await activeLinkForUser(ctx, userId))?.wallet ?? null,
      }
    }
    const history = async (asset: string) =>
      Promise.all(
        (await statusHistory(ctx, asset)).map(async (h) => {
          const actor = await ctx.db.get(h.actorUserId)
          return {
            seq: h.seq, from: h.from, to: h.to, reasonCode: h.reasonCode, caseRef: h.caseRef, timestamp: h.timestamp,
            txSignature: h.txSignature ?? null, actor: actor?.email ?? actor?.walletAddress ?? String(h.actorUserId),
          }
        }),
      )
    return {
      clan: await Promise.all(
        found.clan.map(async (m) => ({
          asset: m.asset, categoryId: m.categoryId, serial: m.serial, wallet: m.wallet, status: m.status, onChain: m.chainStatus === m.status,
          mintTx: m.mintTx, member: await member(m.userId), history: await history(m.asset),
        })),
      ),
      certificates: await Promise.all(
        found.certificates.map(async (c) => ({
          asset: c.asset, certificateId: c.certificateId, wallet: c.currentHolder, status: c.status, onChain: c.chainStatus === c.status,
          mintTx: c.mintTx, member: await member(c.userId), history: await history(c.asset),
        })),
      ),
    }
  },
})
