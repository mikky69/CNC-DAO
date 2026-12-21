import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import { audit, getViewer, rateLimit, requireCapability } from "./lib/auth"

function validateCampaign(args: { name: string; region: string; participantLimit: number; description: string; imageUrl?: string }) {
  if (!args.name.trim() || args.name.length > 120) throw new ConvexError("Campaign name is required (max 120 chars)")
  if (!args.region.trim() || args.region.length > 120) throw new ConvexError("Region is required (max 120 chars)")
  if (!Number.isInteger(args.participantLimit) || args.participantLimit < 1 || args.participantLimit > 100_000) {
    throw new ConvexError("Participant limit must be between 1 and 100000")
  }
  if (args.description.length > 5000) throw new ConvexError("Description is too long")
  if (args.imageUrl && args.imageUrl.length > 2_000_000) throw new ConvexError("Image is too large")
}

const campaignFields = {
  name: v.string(),
  region: v.string(),
  participantLimit: v.number(),
  description: v.string(),
  imageUrl: v.optional(v.string()),
}

export const create = mutation({
  args: { sessionToken: v.string(), ...campaignFields },
  handler: async (ctx, args) => {
    const { user } = await requireCapability(ctx, args.sessionToken, "campaign:create")
    validateCampaign(args)
    await rateLimit(ctx, `campaign:create:${user._id}`, 20, 24 * 60 * 60 * 1000)
    const id = await ctx.db.insert("campaigns", {
      name: args.name.trim(),
      region: args.region.trim(),
      participantLimit: args.participantLimit,
      description: args.description,
      imageUrl: args.imageUrl,
      createdBy: user.displayName || user.name || user.walletAddress || "Unknown",
      createdByWallet: user.walletAddress ?? `user:${user._id}`,
      joined: 0,
      createdAt: new Date().toISOString(),
    })
    return await ctx.db.get(id)
  },
})

export const join = mutation({
  args: { sessionToken: v.string(), campaignId: v.id("campaigns") },
  handler: async (ctx, args) => {
    const { user } = await requireCapability(ctx, args.sessionToken, "campaign:join")
    const campaign = await ctx.db.get(args.campaignId)
    if (!campaign) throw new ConvexError("Campaign not found")
    const already = await ctx.db
      .query("campaignMembers")
      .withIndex("by_campaign_user", (q) => q.eq("campaignId", args.campaignId).eq("userId", user._id))
      .first()
    if (already) throw new ConvexError("You have already joined this campaign")
    if (campaign.joined >= campaign.participantLimit) throw new ConvexError("This campaign is already full")
    await ctx.db.insert("campaignMembers", {
      campaignId: args.campaignId,
      userId: user._id,
      joinedAt: new Date().toISOString(),
    })
    await ctx.db.patch(args.campaignId, { joined: campaign.joined + 1 })
    return await ctx.db.get(args.campaignId)
  },
})

export const myMemberships = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return []
    const rows = await ctx.db
      .query("campaignMembers")
      .withIndex("by_userId", (q) => q.eq("userId", viewer.user._id))
      .collect()
    return rows.map((r) => r.campaignId)
  },
})

export const update = mutation({
  args: { sessionToken: v.string(), campaignId: v.id("campaigns"), ...campaignFields },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, args.sessionToken, "campaign:edit")
    const campaign = await ctx.db.get(args.campaignId)
    if (!campaign) throw new ConvexError("Campaign not found")
    validateCampaign(args)
    if (args.participantLimit < campaign.joined) {
      throw new ConvexError("Participant limit cannot be lower than the number already joined")
    }
    await ctx.db.patch(args.campaignId, {
      name: args.name.trim(),
      region: args.region.trim(),
      participantLimit: args.participantLimit,
      description: args.description,
      imageUrl: args.imageUrl,
    })
    await audit(ctx, {
      actorUserId: viewer.user._id,
      actor: viewer.user.email ?? String(viewer.user._id),
      action: "campaign.update",
      targetType: "campaign",
      targetId: String(args.campaignId),
    })
    return await ctx.db.get(args.campaignId)
  },
})

export const remove = mutation({
  args: { sessionToken: v.string(), campaignId: v.id("campaigns") },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, args.sessionToken, "campaign:delete")
    const campaign = await ctx.db.get(args.campaignId)
    if (!campaign) throw new ConvexError("Campaign not found")
    await ctx.db.delete(args.campaignId)
    await audit(ctx, {
      actorUserId: viewer.user._id,
      actor: viewer.user.email ?? String(viewer.user._id),
      action: "campaign.delete",
      targetType: "campaign",
      targetId: String(args.campaignId),
      details: { name: campaign.name },
    })
    return { success: true }
  },
})

export const list = query({
  args: {},
  handler: async (ctx) => {
    return ctx.db.query("campaigns").order("desc").collect()
  },
})
