import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import { audit, getViewer, rateLimit, requireCapability } from "./lib/auth"

/**
 * Nature Hero applications (off-chain workflow).
 *
 * Approval here grants the application role `nature_hero`. It does NOT make
 * the user an on-chain validator: the verifier manager must still call
 * `approve_validator` on the naturre programme with the hero's account hash
 * and linked wallet. Certificate quorum only counts on-chain validator votes.
 */
export const apply = mutation({
  args: {
    sessionToken: v.string(),
    fullName: v.string(),
    email: v.string(),
    cityRegion: v.string(),
    country: v.string(),
    motivation: v.string(),
    experience: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCapability(ctx, args.sessionToken, "hero:apply")
    if (user.role === "nature_hero" || user.role === "admin" || user.role === "super_admin") {
      throw new ConvexError("You are already a Nature Hero")
    }
    for (const [k, max] of [["fullName", 120], ["email", 200], ["cityRegion", 120], ["country", 80], ["motivation", 5000]] as const) {
      const value = args[k].trim()
      if (!value || value.length > max) throw new ConvexError(`Invalid ${k}`)
    }
    if (args.experience && args.experience.length > 5000) throw new ConvexError("Experience is too long")
    await rateLimit(ctx, `hero:apply:${user._id}`, 3, 24 * 60 * 60 * 1000)

    const existing = await ctx.db
      .query("natureHeroApplications")
      .withIndex("by_userId", (q) => q.eq("userId", user._id))
      .filter((q) => q.eq(q.field("status"), "pending"))
      .first()
    if (existing) throw new ConvexError("You already have a pending application")

    const id = await ctx.db.insert("natureHeroApplications", {
      userId: user._id,
      walletAddress: user.walletAddress ?? `user:${user._id}`,
      fullName: args.fullName.trim(),
      email: args.email.trim().toLowerCase(),
      cityRegion: args.cityRegion.trim(),
      country: args.country.trim(),
      motivation: args.motivation.trim(),
      experience: args.experience,
      status: "pending",
      submittedAt: new Date().toISOString(),
    })
    await ctx.db.patch(user._id, { role: "nature_hero_pending" })
    return { application: await ctx.db.get(id), role: "nature_hero_pending" as const }
  },
})

export const myApplication = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return null
    return ctx.db
      .query("natureHeroApplications")
      .withIndex("by_userId", (q) => q.eq("userId", viewer.user._id))
      .order("desc")
      .first()
  },
})

export const listApplications = query({
  args: { sessionToken: v.string() },
  handler: async (ctx, args) => {
    await requireCapability(ctx, args.sessionToken, "hero:review")
    return ctx.db.query("natureHeroApplications").order("desc").collect()
  },
})

export const setApplicationStatus = mutation({
  args: {
    sessionToken: v.string(),
    applicationId: v.id("natureHeroApplications"),
    status: v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected")),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, args.sessionToken, "hero:review")
    const application = await ctx.db.get(args.applicationId)
    if (!application) throw new ConvexError("Application not found")
    if (application.userId === viewer.user._id) throw new ConvexError("You cannot review your own application")

    await ctx.db.patch(args.applicationId, {
      status: args.status,
      reviewedBy: String(viewer.user._id),
      reason: args.reason,
    })
    const applicant = await ctx.db.get(application.userId)
    // Never downgrade an admin through the hero workflow.
    if (applicant && applicant.role !== "admin" && applicant.role !== "super_admin") {
      if (args.status === "approved") await ctx.db.patch(application.userId, { role: "nature_hero" })
      else if (args.status === "rejected") await ctx.db.patch(application.userId, { role: "user" })
      else await ctx.db.patch(application.userId, { role: "nature_hero_pending" })
    }
    await audit(ctx, {
      actorUserId: viewer.user._id,
      actor: viewer.user.email ?? String(viewer.user._id),
      action: `hero_application.${args.status}`,
      targetType: "natureHeroApplication",
      targetId: String(args.applicationId),
      details: { applicant: String(application.userId), reason: args.reason ?? null },
    })
    return await ctx.db.get(args.applicationId)
  },
})
