/**
 * Naturre server-side identity, RBAC, rate limiting and secret checks.
 *
 * Rules enforced here:
 *  - Identity is derived ONLY from an opaque session token. No public function
 *    accepts a `userId` / `adminId` as proof of identity.
 *  - Session tokens are random 256-bit values; only sha256(token) is stored.
 *  - Roles grant default capabilities; admins may grant extra capabilities.
 *  - Server-to-server calls (Next.js API routes, indexer) present a shared
 *    secret from the Convex environment. If the secret is not configured the
 *    call FAILS CLOSED.
 */
import { ConvexError } from "convex/values"
import type { Doc, Id } from "../_generated/dataModel"
import type { MutationCtx, QueryCtx } from "../_generated/server"

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000

export type Role = Doc<"users">["role"]

export const CAPABILITIES = [
  "profile:edit",
  "wallet:link",
  "tree:register",
  "hero:apply",
  "campaign:join",
  "campaign:create",
  "campaign:edit",
  "campaign:delete",
  "tree:review",
  "hero:review",
  "users:list",
  "users:set_role",
  "users:deactivate",
  "users:grant_admin",
  "messages:manage",
  "clan:moderate",
  "clan:review_art",
  "certificate:lifecycle",
  "audit:read",
  "protocol:admin",
] as const
export type Capability = (typeof CAPABILITIES)[number]

const BASE: Capability[] = ["profile:edit", "wallet:link", "tree:register", "hero:apply", "campaign:join"]
const HERO: Capability[] = [...BASE, "campaign:create", "campaign:edit", "tree:review"]
const ADMIN: Capability[] = [
  ...HERO,
  "campaign:delete",
  "hero:review",
  "users:list",
  "users:set_role",
  "users:deactivate",
  "messages:manage",
  "clan:moderate",
  "clan:review_art",
  "certificate:lifecycle",
  "audit:read",
]

export const ROLE_CAPABILITIES: Record<Role, readonly Capability[]> = {
  user: BASE,
  nature_hero_pending: BASE,
  nature_hero: HERO,
  admin: ADMIN,
  super_admin: [...ADMIN, "users:grant_admin", "protocol:admin"],
}

export function capabilitiesFor(user: Pick<Doc<"users">, "role" | "capabilities">): Capability[] {
  const set = new Set<Capability>(ROLE_CAPABILITIES[user.role] ?? [])
  for (const c of user.capabilities ?? []) {
    if ((CAPABILITIES as readonly string[]).includes(c)) set.add(c as Capability)
  }
  return [...set]
}

// ─── Crypto helpers ─────────────────────────────────────

export function bytesToHex(bytes: Uint8Array): string {
  let out = ""
  for (const b of bytes) out += b.toString(16).padStart(2, "0")
  return out
}

export function randomHex(byteLength = 32): string {
  const arr = new Uint8Array(byteLength)
  crypto.getRandomValues(arr)
  return bytesToHex(arr)
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest("SHA-256", data as unknown as ArrayBuffer)
  return bytesToHex(new Uint8Array(digest))
}

/** Constant-time string comparison (length is not secret). */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

// ─── Server secrets (fail closed) ───────────────────────

const MIN_SECRET_LEN = 32

function assertSecret(envName: string, provided: string | undefined) {
  const configured = process.env[envName]
  if (!configured || configured.length < MIN_SECRET_LEN) {
    throw new ConvexError(`Server misconfigured: ${envName} is not set`)
  }
  if (!provided || !timingSafeEqual(configured, provided)) {
    throw new ConvexError("Unauthorized")
  }
}

/** Next.js API routes (attestor, IPFS, generation, OAuth bridge). */
export function assertServerSecret(provided: string | undefined) {
  assertSecret("NATURRE_SERVER_SECRET", provided)
}

/** Blockchain indexer daemon. */
export function assertIndexerSecret(provided: string | undefined) {
  assertSecret("INDEXER_SYNC_SECRET", provided)
}

// ─── Sessions ───────────────────────────────────────────

export async function createSession(
  ctx: MutationCtx,
  userId: Id<"users">,
  provider: string,
): Promise<{ sessionToken: string; expiresAt: string }> {
  const sessionToken = randomHex(32)
  const tokenHash = await sha256Hex(sessionToken)
  const now = Date.now()
  const expiresAt = new Date(now + SESSION_TTL_MS).toISOString()
  await ctx.db.insert("sessions", {
    userId,
    tokenHash,
    expiresAt,
    createdAt: new Date(now).toISOString(),
    provider,
  })
  return { sessionToken, expiresAt }
}

// ─── Short-lived access tokens ──────────────────────────
//
// The long-lived session token lives only in an httpOnly cookie handled by the
// Next.js server. Browser code receives a short-lived access token instead:
//   at1.<sessionId>.<expiresAtMs>.<hmac>
// hmac = HMAC-SHA256(NATURRE_SERVER_SECRET, "naturre:access:v1:<sessionId>.<exp>")
// It is bound to one session row, so revoking the session revokes the token.

export const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000
const ACCESS_PREFIX = "at1."

async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret) as unknown as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message) as unknown as ArrayBuffer)
  return bytesToHex(new Uint8Array(sig))
}

function accessSecret(): string | null {
  const s = process.env.NATURRE_SERVER_SECRET
  return s && s.length >= MIN_SECRET_LEN ? s : null
}

export async function issueAccessToken(sessionId: Id<"sessions">, sessionExpiresAt: string, now = Date.now()) {
  const secret = accessSecret()
  if (!secret) throw new ConvexError("Server misconfigured: NATURRE_SERVER_SECRET is not set")
  const exp = Math.min(now + ACCESS_TOKEN_TTL_MS, new Date(sessionExpiresAt).getTime())
  const mac = await hmacHex(secret, `naturre:access:v1:${sessionId}.${exp}`)
  return { accessToken: `${ACCESS_PREFIX}${sessionId}.${exp}.${mac}`, expiresAt: new Date(exp).toISOString() }
}

async function findSessionByAccessToken(ctx: QueryCtx, token: string) {
  const parts = token.slice(ACCESS_PREFIX.length).split(".")
  if (parts.length !== 3) return null
  const [rawId, expStr, mac] = parts
  const exp = Number(expStr)
  if (!/^\d{13}$/.test(expStr) || !Number.isFinite(exp) || exp <= Date.now()) return null
  if (!/^[0-9a-f]{64}$/.test(mac)) return null
  const secret = accessSecret()
  if (!secret) return null
  const expected = await hmacHex(secret, `naturre:access:v1:${rawId}.${expStr}`)
  if (!timingSafeEqual(expected, mac)) return null
  const id = ctx.db.normalizeId("sessions", rawId)
  return id ? ctx.db.get(id) : null
}

async function findSession(ctx: QueryCtx, sessionToken: string) {
  if (typeof sessionToken !== "string") return null
  if (sessionToken.startsWith(ACCESS_PREFIX)) return findSessionByAccessToken(ctx, sessionToken)
  if (sessionToken.length !== 64) return null
  const tokenHash = await sha256Hex(sessionToken)
  return ctx.db
    .query("sessions")
    .withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash))
    .first()
}

export async function revokeSession(ctx: MutationCtx, sessionToken: string) {
  const session = await findSession(ctx, sessionToken)
  if (session && !session.revokedAt) {
    await ctx.db.patch(session._id, { revokedAt: new Date().toISOString() })
  }
}

export type Viewer = {
  user: Doc<"users">
  session: Doc<"sessions">
  capabilities: Capability[]
}

/** Returns the viewer or null. Never throws for bad tokens. */
export async function getViewer(ctx: QueryCtx, sessionToken: string | undefined): Promise<Viewer | null> {
  if (!sessionToken) return null
  const session = await findSession(ctx, sessionToken)
  if (!session || session.revokedAt) return null
  if (new Date(session.expiresAt).getTime() <= Date.now()) return null
  const user = await ctx.db.get(session.userId)
  if (!user || user.isActive === false || user.deactivatedAt) return null
  return { user, session, capabilities: capabilitiesFor(user) }
}

export async function requireViewer(ctx: QueryCtx, sessionToken: string | undefined): Promise<Viewer> {
  const viewer = await getViewer(ctx, sessionToken)
  if (!viewer) throw new ConvexError("Not authenticated")
  return viewer
}

export async function requireCapability(
  ctx: QueryCtx,
  sessionToken: string | undefined,
  capability: Capability,
): Promise<Viewer> {
  const viewer = await requireViewer(ctx, sessionToken)
  if (!viewer.capabilities.includes(capability)) {
    throw new ConvexError(`Forbidden: missing capability ${capability}`)
  }
  return viewer
}

export function hasCapability(viewer: Viewer | null, capability: Capability): boolean {
  return Boolean(viewer?.capabilities.includes(capability))
}

// ─── Rate limiting (fixed window, mutation-only) ────────

export async function rateLimit(
  ctx: MutationCtx,
  key: string,
  limit: number,
  windowMs: number,
): Promise<void> {
  const now = Date.now()
  const existing = await ctx.db
    .query("rateLimits")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first()
  if (!existing || now - existing.windowStart >= windowMs) {
    if (existing) await ctx.db.patch(existing._id, { windowStart: now, count: 1 })
    else await ctx.db.insert("rateLimits", { key, windowStart: now, count: 1 })
    return
  }
  if (existing.count >= limit) {
    throw new ConvexError("Too many requests. Please try again later.")
  }
  await ctx.db.patch(existing._id, { count: existing.count + 1 })
}

// ─── Audit log ──────────────────────────────────────────

export async function audit(
  ctx: MutationCtx,
  entry: {
    actorUserId?: Id<"users">
    actor: string
    action: string
    targetType?: string
    targetId?: string
    details?: Record<string, unknown>
    txSignature?: string
  },
) {
  await ctx.db.insert("auditLogs", {
    actorUserId: entry.actorUserId,
    actor: entry.actor,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    details: entry.details ? JSON.stringify(entry.details) : undefined,
    txSignature: entry.txSignature,
    createdAt: new Date().toISOString(),
  })
}

// ─── Public projections ─────────────────────────────────

export function toPublicUser(user: Doc<"users">) {
  return {
    _id: user._id,
    name: user.name ?? null,
    walletAddress: user.walletAddress ?? null,
    displayName: user.displayName ?? null,
    bio: user.bio ?? null,
    avatar: user.avatar ?? null,
    role: user.role,
    joinedAt: user.joinedAt,
  }
}

/** Projection for the user themself and for admins (includes email). */
export function toPrivateUser(user: Doc<"users">) {
  return {
    ...toPublicUser(user),
    email: user.email ?? null,
    country: user.country ?? null,
    isActive: user.isActive !== false && !user.deactivatedAt,
    capabilities: capabilitiesFor(user),
    /** On-chain identity hash (already public on-chain; not personal data). */
    accountHash: user.accountHash ?? null,
    isValidatorActive: user.isValidatorActive ?? false,
  }
}
