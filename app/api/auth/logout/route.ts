import { NextResponse } from "next/server"
import { api } from "@/convex/_generated/api"
import { convex, route } from "@/lib/server/context"
import { assertSameOrigin, clearSessionCookie, readSessionCookie } from "@/lib/server/session"

export const runtime = "nodejs"

/** Revokes the session server-side and clears the cookie. */
export const POST = route(async (req, env) => {
  assertSameOrigin(req, env)
  const token = readSessionCookie(req)
  if (token) await convex(env).mutation(api.users.logout, { sessionToken: token })
  return clearSessionCookie(NextResponse.json({ ok: true }), req)
})
