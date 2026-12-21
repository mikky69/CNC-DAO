import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import type { MutationCtx, QueryCtx } from "./_generated/server"
import type { Id } from "./_generated/dataModel"
import { audit, rateLimit, requireCapability, sha256Hex } from "./lib/auth"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function submitMessageHandler(
  ctx: MutationCtx,
  args: { name: string; email: string; message: string },
) {
  const name = args.name.trim()
  const email = args.email.trim().toLowerCase()
  const message = args.message.trim()
  if (!name || !email || !message) throw new ConvexError("Please provide all required fields")
  if (!EMAIL_RE.test(email)) throw new ConvexError("Please enter a valid email address")
  if (name.length > 120 || message.length > 5000) throw new ConvexError("Message is too long")
  // Rate limit by hashed email (no raw email in the limiter key).
  await rateLimit(ctx, `contact:${await sha256Hex(email)}`, 5, 60 * 60 * 1000)
  const messageId = await ctx.db.insert("contactMessages", {
    name,
    email,
    message,
    status: "unread",
    createdAt: new Date().toISOString(),
  })
  return { success: true, messageId }
}

export async function listMessagesHandler(ctx: QueryCtx, args: { sessionToken: string }) {
  await requireCapability(ctx, args.sessionToken, "messages:manage")
  const messages = await ctx.db.query("contactMessages").collect()
  return messages.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
}

export async function updateMessageStatusHandler(
  ctx: MutationCtx,
  args: { sessionToken: string; messageId: Id<"contactMessages">; status: "unread" | "read" | "resolved" },
) {
  await requireCapability(ctx, args.sessionToken, "messages:manage")
  const target = await ctx.db.get(args.messageId)
  if (!target) throw new ConvexError("Message not found")
  await ctx.db.patch(args.messageId, { status: args.status })
  return { success: true }
}

export async function removeMessageHandler(
  ctx: MutationCtx,
  args: { sessionToken: string; messageId: Id<"contactMessages"> },
) {
  const viewer = await requireCapability(ctx, args.sessionToken, "messages:manage")
  const target = await ctx.db.get(args.messageId)
  if (!target) throw new ConvexError("Message not found")
  await ctx.db.delete(args.messageId)
  await audit(ctx, {
    actorUserId: viewer.user._id,
    actor: viewer.user.email ?? String(viewer.user._id),
    action: "contact_message.delete",
    targetType: "contactMessage",
    targetId: String(args.messageId),
  })
  return { success: true }
}

export const submit = mutation({
  args: { name: v.string(), email: v.string(), message: v.string() },
  handler: submitMessageHandler,
})

export const list = query({
  args: { sessionToken: v.string() },
  handler: listMessagesHandler,
})

export const updateStatus = mutation({
  args: {
    sessionToken: v.string(),
    messageId: v.id("contactMessages"),
    status: v.union(v.literal("unread"), v.literal("read"), v.literal("resolved")),
  },
  handler: updateMessageStatusHandler,
})

export const remove = mutation({
  args: { sessionToken: v.string(), messageId: v.id("contactMessages") },
  handler: removeMessageHandler,
})
