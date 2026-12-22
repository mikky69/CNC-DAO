import "./guard"
import { NextResponse } from "next/server"
import { api } from "../../convex/_generated/api"
import { HttpError, convex } from "./context"
import type { ServerEnv } from "./env"

/**
 * Cookie-held sessions.
 *
 * The long-lived Convex session token is stored ONLY in an httpOnly cookie, so
 * page scripts (and therefore XSS) cannot read or exfiltrate it. Browser code
 * receives a short-lived access token (15 min, in memory) from /api/auth/token.
 *
 * CSRF: every state-changing auth route requires
 *   - an Origin header equal to the app's own origin, and
 *   - the custom header `x-naturre-csrf: 1` (forces a CORS preflight that a
 *     cross-site page cannot pass),
 * on top of SameSite=Strict on the cookie.
 */

export const CSRF_HEADER = "x-naturre-csrf"
const SESSION_TTL_S = 7 * 24 * 60 * 60

function isHttps(req: Request) {
  const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "")
  return proto === "https"
}

/** `__Host-` prefix requires Secure + Path=/ + no Domain; used whenever served over HTTPS. */
export function cookieName(req: Request) {
  return isHttps(req) ? "__Host-naturre_session" : "naturre_session"
}

export function readSessionCookie(req: Request): string | null {
  const name = cookieName(req)
  const raw = req.headers.get("cookie") ?? ""
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.trim().split("=")
    if (k === name) {
      const v = decodeURIComponent(rest.join("="))
      return /^[0-9a-f]{64}$/.test(v) ? v : null
    }
  }
  return null
}

export function setSessionCookie(res: NextResponse, req: Request, token: string, expiresAt?: string) {
  const maxAge = expiresAt ? Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)) : SESSION_TTL_S
  res.cookies.set({
    name: cookieName(req),
    value: token,
    httpOnly: true,
    secure: isHttps(req),
    sameSite: "strict",
    path: "/",
    maxAge,
  })
  return res
}

export function clearSessionCookie(res: NextResponse, req: Request) {
  res.cookies.set({ name: cookieName(req), value: "", httpOnly: true, secure: isHttps(req), sameSite: "strict", path: "/", maxAge: 0 })
  return res
}

/** Rejects cross-site requests to cookie-authenticated endpoints. */
export function assertSameOrigin(req: Request, env: ServerEnv) {
  if (req.headers.get(CSRF_HEADER) !== "1") throw new HttpError(403, "Missing CSRF header")
  const origin = req.headers.get("origin")
  if (!origin) throw new HttpError(403, "Missing Origin")
  const self = new URL(req.url)
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? self.host
  let o: URL
  try {
    o = new URL(origin)
  } catch {
    throw new HttpError(403, "Bad Origin")
  }
  const allowed = new Set([host, env.appDomain].filter(Boolean))
  if (!allowed.has(o.host)) throw new HttpError(403, "Cross-site request refused")
}

/** Issues a short-lived access token for a cookie session (null if the session is invalid). */
export async function accessTokenFor(env: ServerEnv, sessionToken: string) {
  return convex(env).query(api.server.issueAccessToken, { serverSecret: env.serverSecret, sessionToken })
}
