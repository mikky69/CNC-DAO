import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import type { Doc } from "./_generated/dataModel"
import { audit, getViewer, requireCapability } from "./lib/auth"
import { appendHistory, nextClanStatus, publicHistory } from "./lib/nftStatus"

/** Clan Identity read models, artwork review and membership moderation. */

function publicMembership(m: Doc<"clanMemberships">) {
  return {
    asset: m.asset,
    categoryId: m.categoryId,
    serial: m.serial,
    wallet: m.wallet,
    metadataUri: m.metadataUri,
    status: m.status,
    mintTx: m.mintTx,
  }
}

export const listCategories = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("clanCategories").collect()
    return rows
      .sort((a, b) => a.categoryId - b.categoryId)
      .map((c) => ({
        categoryId: c.categoryId,
        name: c.name,
        symbol: c.symbol,
        guardianTitle: c.guardianTitle,
        enabled: c.enabled,
        maxSupply: c.maxSupply,
        minted: c.minted,
        remaining: Math.max(0, c.maxSupply - c.minted),
        collectionUri: c.collectionUri,
        collection: c.collection,
      }))
  },
})

export const myMemberships = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return []
    const rows = await ctx.db
      .query("clanMemberships")
      .withIndex("by_userId", (q) => q.eq("userId", viewer.user._id))
      .collect()
    return rows.map(publicMembership)
  },
})

/** Public gallery of minted Clan Identity badges (confirmed on chain only). */
export const gallery = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("clanMemberships").order("desc").take(Math.min(args.limit ?? 60, 200))
    return rows.map(publicMembership)
  },
})

function publicJob(j: Doc<"generationJobs">) {
  return {
    _id: j._id,
    categoryId: j.categoryId,
    character: j.character,
    status: j.status,
    attempt: j.attempt,
    generator: j.generator,
    imageCid: j.imageCid ?? null,
    metadataUri: j.metadataUri ?? null,
    error: j.error ?? null,
    mintTx: j.mintTx ?? null,
    createdAt: j.createdAt,
    updatedAt: j.updatedAt,
  }
}

export const myGenerationJobs = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return []
    const jobs = await ctx.db
      .query("generationJobs")
      .withIndex("by_userId", (q) => q.eq("userId", viewer.user._id))
      .order("desc")
      .collect()
    return jobs.map(publicJob)
  },
})

export const listJobsForReview = query({
  args: { sessionToken: v.string() },
  handler: async (ctx, args) => {
    await requireCapability(ctx, args.sessionToken, "clan:review_art")
    const jobs = await ctx.db
      .query("generationJobs")
      .withIndex("by_status", (q) => q.eq("status", "awaiting_review"))
      .collect()
    return jobs.map((j) => ({ ...publicJob(j), traits: j.traits ?? null, imageSha256: j.imageSha256 ?? null }))
  },
})

export const reviewJob = mutation({
  args: { sessionToken: v.string(), jobId: v.id("generationJobs"), approve: v.boolean(), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, args.sessionToken, "clan:review_art")
    const job = await ctx.db.get(args.jobId)
    if (!job) throw new ConvexError("Job not found")
    if (job.status !== "awaiting_review") throw new ConvexError("Job is not awaiting review")
    if (job.userId === viewer.user._id) throw new ConvexError("You cannot review your own artwork")
    await ctx.db.patch(args.jobId, {
      status: args.approve ? "ready" : "rejected",
      reviewedBy: viewer.user._id,
      error: args.approve ? undefined : args.reason ?? "Rejected by reviewer",
      updatedAt: new Date().toISOString(),
    })
    await audit(ctx, {
      actorUserId: viewer.user._id,
      actor: viewer.user.email ?? String(viewer.user._id),
      action: args.approve ? "clan_art.approve" : "clan_art.reject",
      targetType: "generationJob",
      targetId: String(args.jobId),
      details: { reason: args.reason ?? null },
    })
    return true
  },
})

export const membershipHistory = query({
  args: { asset: v.string() },
  handler: async (ctx, args) => publicHistory(ctx, args.asset),
})

/** Revokes or restores recognition. The badge itself stays in the wallet; its on-chain status attribute follows. */
export const setStatus = mutation({
  args: {
    sessionToken: v.string(),
    asset: v.string(),
    action: v.union(v.literal("revoke"), v.literal("restore")),
    reasonCode: v.number(),
    caseRef: v.string(),
  },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, args.sessionToken, "clan:moderate")
    const m = await ctx.db.query("clanMemberships").withIndex("by_asset", (q) => q.eq("asset", args.asset)).first()
    if (!m) throw new ConvexError("Clan Identity not found")
    if (m.userId === viewer.user._id) throw new ConvexError("You cannot moderate your own membership")
    const status = nextClanStatus(m.status, args.action)
    await appendHistory(ctx, { asset: m.asset, from: m.status, to: status, reasonCode: args.reasonCode, caseRef: args.caseRef, actorUserId: viewer.user._id })
    await ctx.db.patch(m._id, { status, updatedAt: new Date().toISOString() })
    await audit(ctx, {
      actorUserId: viewer.user._id,
      actor: viewer.user.email ?? String(viewer.user._id),
      action: `clan.${args.action}`,
      targetType: "clanMembership",
      targetId: m.asset,
      details: { reasonCode: args.reasonCode, caseRef: args.caseRef },
    })
    return { status }
  },
})
