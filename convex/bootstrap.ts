/**
 * Operator bootstrap for a fresh deployment.
 *
 * There is deliberately no public path to the first super_admin. An operator
 * with Convex deploy access runs:
 *
 *   npx convex run bootstrap:bootstrapSuperAdmin '{"email":"owner@example.com"}'
 *
 * It works only while NO super_admin exists, only for an existing active
 * account, and is audited. Afterwards roles change only via users.setUserRole.
 */
import { v, ConvexError } from "convex/values"
import { internalMutation } from "./_generated/server"
import { audit } from "./lib/auth"

export const bootstrapSuperAdmin = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("role"), "super_admin"))
      .first()
    if (existing) throw new ConvexError("A super admin already exists; use users.setUserRole")
    const email = args.email.trim().toLowerCase()
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first()
    if (!user) throw new ConvexError("No account with that email; register first")
    if (user.isActive === false || user.deactivatedAt) throw new ConvexError("Account is deactivated")
    await ctx.db.patch(user._id, { role: "super_admin" })
    await audit(ctx, { actorUserId: user._id, actor: "operator:cli", action: "bootstrap_super_admin", targetType: "user", targetId: user._id })
    return { userId: user._id, role: "super_admin" }
  },
})
