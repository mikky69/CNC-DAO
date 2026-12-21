import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import type { Doc } from "./_generated/dataModel"
import {
  assertServerSecret,
  audit,
  bytesToHex,
  createSession,
  getViewer,
  requireCapability,
  requireViewer,
  rateLimit,
  revokeSession,
  toPrivateUser,
  toPublicUser,
  timingSafeEqual,
} from "./lib/auth"
import {
  listMessagesHandler,
  removeMessageHandler,
  submitMessageHandler,
  updateMessageStatusHandler,
} from "./messages"

// ─── Password hashing (PBKDF2-SHA256, per-user salt) ────

const PBKDF2_ITERATIONS = 100_000

async function hashPassword(password: string, salt: string): Promise<string> {
  const encoder = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password) as unknown as ArrayBuffer,
    { name: "PBKDF2" },
    false,
    ["deriveBits"],
  )
  const hash = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: encoder.encode(salt) as unknown as ArrayBuffer, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    keyMaterial,
    256,
  )
  return bytesToHex(new Uint8Array(hash))
}

function generateSalt(): string {
  const array = new Uint8Array(16)
  crypto.getRandomValues(array)
  return bytesToHex(array)
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const GENERIC_LOGIN_ERROR = "Invalid email or password"

function isDeactivated(user: Doc<"users">) {
  return user.isActive === false || Boolean(user.deactivatedAt)
}

// ─── Email / password ───────────────────────────────────

export const register = mutation({
  args: {
    email: v.string(),
    password: v.string(),
    name: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const email = normalizeEmail(args.email)
    if (!EMAIL_RE.test(email)) throw new ConvexError("Please enter a valid email address")
    if (args.password.length < 8) throw new ConvexError("Password must be at least 8 characters")
    await rateLimit(ctx, `register:${email}`, 5, 60 * 60 * 1000)

    const existing = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first()
    if (existing) throw new ConvexError("A user with this email already exists")

    const salt = generateSalt()
    const passwordHash = await hashPassword(args.password, salt)
    const userId = await ctx.db.insert("users", {
      email,
      passwordHash: `${salt}:${passwordHash}`,
      name: args.name?.trim() || undefined,
      role: "user",
      isActive: true,
      authProvider: "password",
      joinedAt: new Date().toISOString(),
    })
    const created = await ctx.db.get(userId)
    if (!created) throw new ConvexError("Failed to create user")
    const session = await createSession(ctx, userId, "password")
    return { ...session, user: toPrivateUser(created) }
  },
})

export const login = mutation({
  args: { email: v.string(), password: v.string() },
  handler: async (ctx, args) => {
    const email = normalizeEmail(args.email)
    await rateLimit(ctx, `login:${email}`, 10, 15 * 60 * 1000)

    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first()
    // Same error for unknown email, wrong password and wallet-only accounts:
    // do not reveal which emails are registered.
    //
    // Failures are RETURNED, not thrown: a thrown error rolls back the whole
    // mutation, including the rate-limit increment above, which would make
    // brute-force attempts free.
    if (!user || !user.passwordHash) return { ok: false as const, error: GENERIC_LOGIN_ERROR }
    const [salt, storedHash] = user.passwordHash.split(":")
    const hash = await hashPassword(args.password, salt ?? "")
    if (!storedHash || !timingSafeEqual(hash, storedHash)) return { ok: false as const, error: GENERIC_LOGIN_ERROR }
    if (isDeactivated(user)) return { ok: false as const, error: "Account is deactivated" }

    const session = await createSession(ctx, user._id, "password")
    return { ok: true as const, ...session, user: toPrivateUser(user) }
  },
})

export const logout = mutation({
  args: { sessionToken: v.string() },
  handler: async (ctx, args) => {
    await revokeSession(ctx, args.sessionToken)
    return { success: true }
  },
})

// ─── OAuth bridge (called only by the Next.js server) ───

/**
 * Exchanges a verified next-auth (Google) session for a Convex session.
 * The Next.js route verifies the OAuth session with getServerSession() and
 * presents NATURRE_SERVER_SECRET; the browser can never call this directly
 * with a forged email.
 */
export const oauthSignIn = mutation({
  args: {
    serverSecret: v.string(),
    provider: v.string(),
    email: v.string(),
    name: v.optional(v.string()),
    image: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const email = normalizeEmail(args.email)
    if (!EMAIL_RE.test(email)) throw new ConvexError("Invalid OAuth email")

    let user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first()
    if (!user) {
      const id = await ctx.db.insert("users", {
        email,
        name: args.name,
        avatar: args.image,
        role: "user",
        isActive: true,
        authProvider: args.provider,
        joinedAt: new Date().toISOString(),
      })
      user = await ctx.db.get(id)
      if (!user) throw new ConvexError("Failed to create user")
    }
    if (isDeactivated(user)) throw new ConvexError("Account is deactivated")
    const session = await createSession(ctx, user._id, args.provider)
    return { ...session, user: toPrivateUser(user) }
  },
})

// ─── Current user ───────────────────────────────────────

export const me = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return null
    return { ...toPrivateUser(viewer.user), sessionExpiresAt: viewer.session.expiresAt }
  },
})

/** Public profile lookup: never returns email or other private fields. */
export const get = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId)
    if (!user || isDeactivated(user)) return null
    return toPublicUser(user)
  },
})

export const updateProfile = mutation({
  args: {
    sessionToken: v.string(),
    displayName: v.optional(v.string()),
    bio: v.optional(v.string()),
    avatar: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCapability(ctx, args.sessionToken, "profile:edit")
    const patch: { displayName?: string; bio?: string; avatar?: string } = {}
    if (args.displayName !== undefined) {
      if (args.displayName.length > 60) throw new ConvexError("Display name is too long")
      patch.displayName = args.displayName.trim()
    }
    if (args.bio !== undefined) {
      if (args.bio.length > 500) throw new ConvexError("Bio is too long")
      patch.bio = args.bio
    }
    if (args.avatar !== undefined) {
      // Data URLs are accepted for backwards compatibility; cap the size.
      if (args.avatar.length > 400_000) throw new ConvexError("Avatar image is too large")
      if (args.avatar && !/^(data:image\/(png|jpeg|webp|gif);base64,|https:\/\/)/.test(args.avatar)) {
        throw new ConvexError("Unsupported avatar format")
      }
      patch.avatar = args.avatar
    }
    await ctx.db.patch(user._id, patch)
    const updated = await ctx.db.get(user._id)
    if (!updated) throw new ConvexError("User not found")
    return toPrivateUser(updated)
  },
})

// ─── Admin: users ───────────────────────────────────────

export const listUsers = query({
  args: { sessionToken: v.string() },
  handler: async (ctx, args) => {
    await requireCapability(ctx, args.sessionToken, "users:list")
    const docs = await ctx.db.query("users").collect()
    return docs.map(toPrivateUser)
  },
})

const assignableRoles = v.union(
  v.literal("user"),
  v.literal("nature_hero_pending"),
  v.literal("nature_hero"),
  v.literal("admin"),
  v.literal("super_admin"),
)

export const setUserRole = mutation({
  args: { sessionToken: v.string(), userId: v.id("users"), role: assignableRoles },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, args.sessionToken, "users:set_role")
    const target = await ctx.db.get(args.userId)
    if (!target) throw new ConvexError("User not found")
    if (target._id === viewer.user._id) throw new ConvexError("You cannot change your own role")

    const privileged = (r: string) => r === "admin" || r === "super_admin"
    if ((privileged(args.role) || privileged(target.role)) && !viewer.capabilities.includes("users:grant_admin")) {
      throw new ConvexError("Only a super admin can grant or remove admin roles")
    }
    // NOTE: the Convex role is an application role. An on-chain Nature Hero
    // validator profile is still required (approve_validator) before a hero's
    // vote counts towards certificate issuance.
    await ctx.db.patch(args.userId, { role: args.role })
    await audit(ctx, {
      actorUserId: viewer.user._id,
      actor: viewer.user.email ?? String(viewer.user._id),
      action: "user.set_role",
      targetType: "user",
      targetId: String(args.userId),
      details: { from: target.role, to: args.role },
    })
    const updated = await ctx.db.get(args.userId)
    return updated ? toPrivateUser(updated) : null
  },
})

/**
 * Deactivates (never deletes) a user. User records back on-chain identity
 * hashes, certificates and audit history, so they are retained.
 */
export const deactivateUser = mutation({
  args: { sessionToken: v.string(), userId: v.id("users"), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, args.sessionToken, "users:deactivate")
    if (viewer.user._id === args.userId) throw new ConvexError("You cannot deactivate your own account")
    const target = await ctx.db.get(args.userId)
    if (!target) throw new ConvexError("User not found")
    if ((target.role === "admin" || target.role === "super_admin") && !viewer.capabilities.includes("users:grant_admin")) {
      throw new ConvexError("Only a super admin can deactivate an admin")
    }
    await ctx.db.patch(args.userId, { isActive: false, deactivatedAt: new Date().toISOString() })
    const sessions = await ctx.db
      .query("sessions")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .collect()
    const now = new Date().toISOString()
    for (const s of sessions) if (!s.revokedAt) await ctx.db.patch(s._id, { revokedAt: now })
    await audit(ctx, {
      actorUserId: viewer.user._id,
      actor: viewer.user.email ?? String(viewer.user._id),
      action: "user.deactivate",
      targetType: "user",
      targetId: String(args.userId),
      details: { reason: args.reason ?? null },
    })
    return true
  },
})

export const reactivateUser = mutation({
  args: { sessionToken: v.string(), userId: v.id("users") },
  handler: async (ctx, args) => {
    const viewer = await requireCapability(ctx, args.sessionToken, "users:deactivate")
    await ctx.db.patch(args.userId, { isActive: true, deactivatedAt: undefined })
    await audit(ctx, {
      actorUserId: viewer.user._id,
      actor: viewer.user.email ?? String(viewer.user._id),
      action: "user.reactivate",
      targetType: "user",
      targetId: String(args.userId),
    })
    return true
  },
})

/** Backwards-compatible name used by the admin UI; deactivates instead of deleting. */
export const removeUser = deactivateUser

export const listAuditLog = query({
  args: { sessionToken: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireCapability(ctx, args.sessionToken, "audit:read")
    return ctx.db
      .query("auditLogs")
      .withIndex("by_createdAt")
      .order("desc")
      .take(Math.min(args.limit ?? 100, 500))
  },
})

export const listMySessions = query({
  args: { sessionToken: v.string() },
  handler: async (ctx, args) => {
    const { user, session } = await requireViewer(ctx, args.sessionToken)
    const sessions = await ctx.db
      .query("sessions")
      .withIndex("by_userId", (q) => q.eq("userId", user._id))
      .collect()
    return sessions
      .filter((s) => s.tokenHash && !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now())
      .map((s) => ({ _id: s._id, provider: s.provider ?? null, createdAt: s.createdAt ?? null, expiresAt: s.expiresAt, current: s._id === session._id }))
  },
})

// ─── Contact messages (kept on `users` for existing UI imports) ───

export const listMessages = query({
  args: { sessionToken: v.string() },
  handler: listMessagesHandler,
})

export const submitMessage = mutation({
  args: { name: v.string(), email: v.string(), message: v.string() },
  handler: submitMessageHandler,
})

export const updateMessageStatus = mutation({
  args: {
    sessionToken: v.string(),
    messageId: v.id("contactMessages"),
    status: v.union(v.literal("unread"), v.literal("read"), v.literal("resolved")),
  },
  handler: updateMessageStatusHandler,
})

export const removeMessage = mutation({
  args: { sessionToken: v.string(), messageId: v.id("contactMessages") },
  handler: removeMessageHandler,
})
