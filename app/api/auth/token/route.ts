import { NextResponse } from "next/server"
import { route } from "@/lib/server/context"
import { accessTokenFor, assertSameOrigin, clearSessionCookie, readSessionCookie } from "@/lib/server/session"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Cookie session → short-lived access token (kept in memory by the page). */
export const POST = route(async (req, env) => {
  assertSameOrigin(req, env)
  const token = readSessionCookie(req)
  // "No session" is a normal state for anonymous visitors: answer 200 with a null token.
  if (!token) return NextResponse.json({ accessToken: null }, { headers: { "Cache-Control": "no-store" } })
  const access = await accessTokenFor(env, token)
  if (!access) return clearSessionCookie(NextResponse.json({ accessToken: null, expired: true }, { headers: { "Cache-Control": "no-store" } }), req)
  const res = NextResponse.json(access)
  res.headers.set("Cache-Control", "no-store")
  return res
})
