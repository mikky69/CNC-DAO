import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import type { Doc } from "./_generated/dataModel"
import { certificateByRef } from "./lib/nftSearch"
import { audit, getViewer, requireCapability } from "./lib/auth"
import { appendHistory, nextCertificateStatus, publicHistory } from "./lib/nftStatus"
import { toPublicTree } from "./trees"

/**
 * Tree Certificate read models and lifecycle. The owner is read from chain at
 * mint and refreshed by the reconciler; explorer links show the live owner.
 */

function publicCertificate(c: Doc<"certificates">) {
  return {
    asset: c.asset,
    certificateId: c.certificateId,
    treeId: c.treeId,
    treeIdHex: c.treeIdHex,
    initialHolder: c.initialHolder,
    currentHolder: c.currentHolder,
    metadataUri: c.metadataUri,
    status: c.status,
    approvers: c.approvers,
    mintTx: c.mintTx,
    issuedAt: c.issuedAt,
  }
}

export const list = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("certificates").order("desc").take(Math.min(args.limit ?? 60, 200))
    return rows.map(publicCertificate)
  },
})

/** Public verification record. `ref` is the NFT address or the certificate ID. */
export const get = query({
  args: { ref: v.string() },
  handler: async (ctx, args) => {
    const row = await certificateByRef(ctx, args.ref)
    if (!row) return null
    const tree = toPublicTree((await ctx.db.get(row.treeId))!)
    return {
      ...publicCertificate(row),
      history: await publicHistory(ctx, row.asset),
      tree: {
        name: tree.name, species: tree.species, region: tree.location, lat: tree.lat, lng: tree.lng, imageUrl: tree.imageUrl ?? null,
        plantingDate: tree.plantingDate ?? null, verifiedAt: tree.verifiedAt ?? null,
      },
    }
  },
})

/** Certificates held by the viewer's linked wallet, or issued to their account. */
export const mine = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return []
    const wallet = viewer.user.walletAddress
    const held = wallet
      ? await ctx.db.query("certificates").withIndex("by_currentHolder", (q) => q.eq("currentHolder", wallet)).collect()
      : []
    const issued = await ctx.db.query("certificates").withIndex("by_userId", (q) => q.eq("userId", viewer.user._id)).collect()
    return [...new Map([...held, ...issued].map((c) => [c.asset, c])).values()].map(publicCertificate)
  },
})

/** Lifecycle change by an authorised admin. The on-chain status attribute follows. */
export const setStatus = mutation({
  args: {
    sessionToken: v.string(),
    asset: v.string(),
    action: v.string(), // at_risk | active | deceased | replaced | revoke | restore
    reasonCode: v.number(),
    caseRef: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, args.sessionToken, "certificate:lifecycle")
    const c = await ctx.db.query("certificates").withIndex("by_asset", (q) => q.eq("asset", args.asset)).first()
    if (!c) throw new ConvexError("Certificate not found")
    if (c.userId === viewer.user._id) throw new ConvexError("You cannot change your own certificate")
    const status = nextCertificateStatus(c.status, args.action, c.statusBeforeRevocation)

    // The planter names the tree being replaced when submitting the new one.
    let replacement: Doc<"trees"> | null = null
    if (args.action === "replaced") {
      replacement = await ctx.db
        .query("trees")
        .withIndex("by_userId", (q) => q.eq("userId", c.userId))
        .filter((q) => q.and(q.eq(q.field("replacesTreeId"), c.treeId), q.eq(q.field("registrationStatus"), "submitted"), q.neq(q.field("status"), "rejected")))
        .first()
      if (!replacement) throw new ConvexError("The planter must first submit a new tree as the replacement for this one")
    }
    await appendHistory(ctx, {
      asset: c.asset, from: c.status, to: status, reasonCode: args.reasonCode, caseRef: args.caseRef,
      actorUserId: viewer.user._id, replacementTreeId: replacement?._id,
    })
    await ctx.db.patch(c._id, {
      status,
      statusBeforeRevocation: args.action === "revoke" ? c.status : undefined,
      updatedAt: new Date().toISOString(),
    })
    await ctx.db.patch(c.treeId, { certificateStatus: status, ...(replacement ? { replacedByTreeId: replacement._id } : {}) })
    await audit(ctx, {
      actorUserId: viewer.user._id,
      actor: viewer.user.email ?? String(viewer.user._id),
      action: `certificate.${args.action}`,
      targetType: "certificate",
      targetId: c.certificateId,
      details: { reasonCode: args.reasonCode, caseRef: args.caseRef },
    })
    return { status }
  },
})
