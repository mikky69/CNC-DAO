"use client"

/**
 * Client session storage.
 *
 * Holds the opaque Convex session token plus a DISPLAY-ONLY cache of the
 * profile (for instant rendering before `users.me` resolves). Nothing here is
 * trusted: every Convex function derives identity and role from the session
 * token server-side, so editing localStorage grants nothing.
 *
 * (File name kept for import compatibility; the old client-side role
 * switching helpers were removed.)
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
const TOKEN_KEY = "naturre_session_token"
export const SESSION_EVENT = "mockuser:change"

function emit() {
  window.dispatchEvent(new Event(SESSION_EVENT))
}

export function getSessionToken(): string | null {
  if (typeof window === "undefined") return null
  const t = localStorage.getItem(TOKEN_KEY)
  return t && /^[0-9a-f]{64}$/.test(t) ? t : null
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

/** Stores a freshly issued session (from login, register, wallet sign-in or OAuth bridge). */
export function setSession(sessionToken: string, user?: ServerUser) {
  if (typeof window === "undefined") return
  localStorage.setItem(TOKEN_KEY, sessionToken)
  if (user) localStorage.setItem(STORAGE_KEY, JSON.stringify(toSessionUser(user)))
  emit()
}

export function clearSession() {
  if (typeof window === "undefined") return
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(STORAGE_KEY)
  emit()
}

/** Backwards-compatible name used by existing UI. Call users.logout first to revoke server-side. */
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
