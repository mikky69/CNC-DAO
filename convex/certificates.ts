import { v } from "convex/values"
import { query } from "./_generated/server"
import type { Doc } from "./_generated/dataModel"
import { getViewer } from "./lib/auth"

/**
 * Tree Certificate read models (cache of chain state written by the indexer).
 * The UI must label these as indexed data and link to the explorer for
 * verification; the on-chain CertificateRecord is authoritative.
 */

function publicCertificate(c: Doc<"certificates">) {
  return {
    certificatePda: c.certificatePda,
    certificateId: c.certificateId,
    certificateNumber: c.certificateNumber,
    treePda: c.treePda,
    treeIdHex: c.treeIdHex,
    asset: c.asset,
    initialHolder: c.initialHolder,
    currentHolder: c.currentHolder ?? c.initialHolder,
    metadataUri: c.metadataUri,
    status: c.status,
    approvers: c.approvers,
    mintTx: c.mintTx ?? null,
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

export const get = query({
  args: { certificatePda: v.optional(v.string()), asset: v.optional(v.string()) },
  handler: async (ctx, args) => {
    let row: Doc<"certificates"> | null = null
    if (args.certificatePda) {
      row = await ctx.db
        .query("certificates")
        .withIndex("by_certificatePda", (q) => q.eq("certificatePda", args.certificatePda!))
        .first()
    } else if (args.asset) {
      row = await ctx.db
        .query("certificates")
        .withIndex("by_asset", (q) => q.eq("asset", args.asset!))
        .first()
    }
    if (!row) return null
    const history = await ctx.db
      .query("certificateStatusHistory")
      .withIndex("by_certificate_seq", (q) => q.eq("certificatePda", row!.certificatePda))
      .collect()
    return { ...publicCertificate(row), history }
  },
})

/** Certificates currently held by (or issued to) the viewer's linked wallet. */
export const mine = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return []
    const out = new Map<string, Doc<"certificates">>()
    const wallet = viewer.user.walletAddress
    if (wallet) {
      const held = await ctx.db
        .query("certificates")
        .withIndex("by_currentHolder", (q) => q.eq("currentHolder", wallet))
        .collect()
      for (const c of held) out.set(c.certificatePda, c)
    }
    const trees = await ctx.db
      .query("trees")
      .withIndex("by_userId", (q) => q.eq("userId", viewer.user._id))
      .collect()
    for (const t of trees) {
      if (!t.certificatePda) continue
      const c = await ctx.db
        .query("certificates")
        .withIndex("by_certificatePda", (q) => q.eq("certificatePda", t.certificatePda!))
        .first()
      if (c) out.set(c.certificatePda, c)
    }
    return [...out.values()].map(publicCertificate)
  },
})
