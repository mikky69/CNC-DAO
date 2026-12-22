import { NextResponse } from "next/server"
import { api } from "@/convex/_generated/api"
import { HttpError, convex, jsonBody, route } from "@/lib/server/context"
import { accessTokenFor, assertSameOrigin, setSessionCookie } from "@/lib/server/session"

export const runtime = "nodejs"

/** Email + password sign-in. The session token goes into an httpOnly cookie only. */
export const POST = route(async (req, env) => {
  assertSameOrigin(req, env)
  const { email, password } = await jsonBody<{ email: string; password: string }>(req)
  if (typeof email !== "string" || typeof password !== "string") throw new HttpError(400, "Email and password are required")
  const res = await convex(env).mutation(api.users.login, { email, password })
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 401 })
  const access = await accessTokenFor(env, res.sessionToken)
  if (!access) throw new HttpError(500, "Could not start session")
  return setSessionCookie(NextResponse.json(access), req, res.sessionToken, res.expiresAt)
})
