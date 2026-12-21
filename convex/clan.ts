import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import type { Doc } from "./_generated/dataModel"
import { audit, getViewer, requireCapability } from "./lib/auth"

/**
 * Clan Identity read models and the artwork review workflow.
 * Supply, ownership and membership status are cached from chain by the
 * indexer; the naturre_clan programme is authoritative.
 */

function publicMembership(m: Doc<"clanMemberships">) {
  return {
    membershipPda: m.membershipPda,
    categoryId: m.categoryId,
    serial: m.serial,
    wallet: m.wallet,
    mint: m.mint,
    metadataUri: m.metadataUri,
    status: m.status,
    mintTx: m.mintTx ?? null,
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
        pda: c.pda ?? null,
      }))
  },
})

export const myMemberships = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return []
    const byUser = await ctx.db
      .query("clanMemberships")
      .withIndex("by_userId", (q) => q.eq("userId", viewer.user._id))
      .collect()
    const byHash = viewer.user.accountHash
      ? await ctx.db
          .query("clanMemberships")
          .withIndex("by_accountHash", (q) => q.eq("accountHash", viewer.user.accountHash!))
          .collect()
      : []
    const seen = new Map<string, Doc<"clanMemberships">>()
    for (const m of [...byUser, ...byHash]) seen.set(m.membershipPda, m)
    return [...seen.values()].map(publicMembership)
  },
})

/** Public gallery of minted Clan Identity badges (on-chain-confirmed only). */
export const gallery = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const rows = await ctx.db.query("clanMemberships").order("desc").take(Math.min(args.limit ?? 60, 200))
    return rows.filter((m) => m.mint && m.mintTx).map(publicMembership)
  },
})

function publicJob(j: Doc<"generationJobs">) {
  return {
    _id: j._id,
    categoryId: j.categoryId,
    character: j.character,
    status: j.status,
    attempt: j.attempt,
    provider: j.provider ?? null,
    model: j.model ?? null,
    imageCid: j.imageCid ?? null,
    metadataUri: j.metadataUri ?? null,
    error: j.error ?? null,
    mintAddress: j.mintAddress ?? null,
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
    return Promise.all(
      jobs.map(async (j) => ({ ...publicJob(j), previewUrl: j.imageStorageId ? await ctx.storage.getUrl(j.imageStorageId) : null })),
    )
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
    return Promise.all(
      jobs.map(async (j) => ({
        ...publicJob(j),
        prompt: j.prompt ?? null,
        templateSources: j.templateSources ?? [],
        traits: j.traits ?? null,
        imageSha256: j.imageSha256 ?? null,
        previewUrl: j.imageStorageId ? await ctx.storage.getUrl(j.imageStorageId) : null,
      })),
    )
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
  args: { membershipPda: v.string() },
  handler: async (ctx, args) => {
    return ctx.db
      .query("membershipStatusHistory")
      .withIndex("by_membership_seq", (q) => q.eq("membershipPda", args.membershipPda))
      .collect()
  },
})
