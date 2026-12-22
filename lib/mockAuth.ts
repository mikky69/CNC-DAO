"use client"

/**
 * Client session state.
 *
 * The long-lived session token lives ONLY in an httpOnly cookie set by the
 * Next.js server (/api/auth/*); page scripts cannot read it. The page holds a
 * short-lived access token (15 min) in memory and refreshes it from the
 * cookie. Nothing session-related is written to localStorage. A DISPLAY-ONLY
 * profile cache is kept for instant rendering; it grants nothing, because
 * every Convex function derives identity and role server-side.
 *
 * (File name kept for import compatibility.)
 */

export type UserRole = "user" | "nature_hero_pending" | "nature_hero" | "admin" | "super_admin"

export const roleLabels: Record<UserRole, { label: string; color: string }> = {
  user: { label: "Registered User", color: "#cccccc" },
  nature_hero_pending: { label: "Nature Hero — Pending Review", color: "#f0a830" },
  nature_hero: { label: "Nature Hero", color: "#1db954" },
  admin: { label: "Admin", color: "#a78bfa" },
  super_admin: { label: "Super Admin", color: "#c084fc" },
}

export type MockUser = {
  /** Convex users document id (display/cache only; never sent as proof of identity). */
  userId?: string
  /** Verified linked wallet, or "" when none is linked. */
  walletAddress: string
  role: UserRole
  displayName?: string
  bio?: string
  avatar?: string
  email?: string
  capabilities?: string[]
  joinedAt: string
}

const STORAGE_KEY = "cncdao_mock_user"
/** Pre-cookie storage key; read once for migration, then deleted. */
const LEGACY_TOKEN_KEY = "naturre_session_token"
export const SESSION_EVENT = "mockuser:change"
export const CSRF_HEADER = "x-naturre-csrf"

export type SessionStatus = "loading" | "authenticated" | "anonymous"

let accessToken: string | null = null
let accessExpiresAt = 0
let status: SessionStatus = typeof window === "undefined" ? "anonymous" : "loading"
let refreshTimer: ReturnType<typeof setTimeout> | null = null
let inflight: Promise<boolean> | null = null
let started = false

function emit() {
  window.dispatchEvent(new Event(SESSION_EVENT))
}

type AccessResponse = { accessToken: string; expiresAt: string; user?: ServerUser }

let generation = 0

function applyAccess(res: AccessResponse) {
  accessToken = res.accessToken
  accessExpiresAt = new Date(res.expiresAt).getTime()
  status = "authenticated"
  if (res.user) localStorage.setItem(STORAGE_KEY, JSON.stringify(toSessionUser(res.user)))
  if (refreshTimer) clearTimeout(refreshTimer)
  const delay = Math.max(5_000, accessExpiresAt - Date.now() - 60_000)
  refreshTimer = setTimeout(() => void refreshSession(), delay)
  emit()
}

function dropLocal() {
  accessToken = null
  accessExpiresAt = 0
  status = "anonymous"
  if (refreshTimer) clearTimeout(refreshTimer)
  refreshTimer = null
  localStorage.removeItem(STORAGE_KEY)
  localStorage.removeItem(LEGACY_TOKEN_KEY)
  emit()
}

/** POST to a same-origin auth route with the CSRF header; cookies ride along. */
export async function authFetch(path: string, body?: unknown): Promise<Response> {
  return fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", [CSRF_HEADER]: "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

/** Exchanges the cookie session for a fresh access token. */
export function refreshSession(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false)
  if (inflight) return inflight
  const gen = generation
  inflight = (async () => {
    try {
      const r = await authFetch("/api/auth/token")
      if (gen !== generation) return false // a logout happened meanwhile
      if (!r.ok) {
        if (r.status === 401) dropLocal()
        else if (status === "loading") {
          status = "anonymous"
          emit()
        }
        return false
      }
      const body = (await r.json()) as Partial<AccessResponse>
      if (!body.accessToken || !body.expiresAt) {
        dropLocal()
        return false
      }
      applyAccess(body as AccessResponse)
      return true
    } catch {
      if (status === "loading") {
        status = "anonymous"
        emit()
      }
      return false
    } finally {
      inflight = null
    }
  })()
  return inflight
}

/** Starts session tracking once per page: migrates a legacy token, else refreshes from the cookie. */
export function initSession() {
  if (typeof window === "undefined" || started) return
  started = true
  const legacy = localStorage.getItem(LEGACY_TOKEN_KEY)
  if (legacy && /^[0-9a-f]{64}$/.test(legacy)) {
    localStorage.removeItem(LEGACY_TOKEN_KEY)
    void authFetch("/api/auth/adopt", { sessionToken: legacy })
      .then(async (r) => (r.ok ? applyAccess((await r.json()) as AccessResponse) : refreshSession()))
      .catch(() => refreshSession())
    return
  }
  void refreshSession()
}

/** The in-memory access token, or null. Never the long-lived session token. */
export function getSessionToken(): string | null {
  if (typeof window === "undefined") return null
  initSession()
  if (accessToken && accessExpiresAt - Date.now() < 30_000) void refreshSession()
  return accessToken && accessExpiresAt > Date.now() ? accessToken : null
}

export function getSessionStatus(): SessionStatus {
  if (typeof window !== "undefined") initSession()
  return status
}

/** Display cache. Not authoritative. */
export function getMockUser(): MockUser | null {
  if (typeof window === "undefined") return null
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function setMockUser(user: MockUser) {
  if (typeof window === "undefined") return
  localStorage.setItem(STORAGE_KEY, JSON.stringify(user))
  emit()
}

type ServerUser = {
  _id: string
  walletAddress: string | null
  role: UserRole
  displayName: string | null
  name?: string | null
  bio: string | null
  avatar: string | null
  email?: string | null
  capabilities?: string[]
  joinedAt: string
}

export function toSessionUser(u: ServerUser): MockUser {
  return {
    userId: u._id,
    walletAddress: u.walletAddress ?? "",
    role: u.role,
    displayName: u.displayName ?? u.name ?? undefined,
    bio: u.bio ?? undefined,
    avatar: u.avatar ?? undefined,
    email: u.email ?? undefined,
    capabilities: u.capabilities,
    joinedAt: u.joinedAt,
  }
}

/** Applies a session response from /api/auth/{login,register,wallet,convex-session}. */
export function setSession(res: AccessResponse) {
  if (typeof window === "undefined") return
  started = true
  applyAccess(res)
}

/** Clears local session state only (use logoutSession to revoke server-side). */
export function clearSession() {
  if (typeof window === "undefined") return
  dropLocal()
}

/** Revokes the server session, clears the cookie and local state. */
export async function logoutSession() {
  if (typeof window === "undefined") return
  generation++
  started = true
  try {
    await authFetch("/api/auth/logout")
  } finally {
    dropLocal()
  }
}

/** Backwards-compatible name used by existing UI. */
export const disconnectMockWallet = clearSession

export function resizeImage(file: File, maxSize = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const canvas = document.createElement("canvas")
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height))
        canvas.width = img.width * scale
        canvas.height = img.height * scale
        const ctx = canvas.getContext("2d")
        if (!ctx) return reject(new Error("Canvas not supported"))
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL("image/jpeg", 0.85))
      }
      img.onerror = reject
      img.src = reader.result as string
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}
