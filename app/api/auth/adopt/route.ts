import { NextResponse } from "next/server"
import { HttpError, jsonBody, route } from "@/lib/server/context"
import { accessTokenFor, assertSameOrigin, setSessionCookie } from "@/lib/server/session"

export const runtime = "nodejs"

/**
 * One-time migration for sessions created before the cookie change: a session
 * token found in localStorage is validated and moved into the httpOnly cookie,
 * then the page deletes its copy. Existing users stay signed in.
 */
export const POST = route(async (req, env) => {
  assertSameOrigin(req, env)
  const { sessionToken } = await jsonBody<{ sessionToken: string }>(req)
  if (typeof sessionToken !== "string" || !/^[0-9a-f]{64}$/.test(sessionToken)) throw new HttpError(400, "Invalid session")
  const access = await accessTokenFor(env, sessionToken)
  if (!access) return NextResponse.json({ error: "Session expired" }, { status: 401 })
  return setSessionCookie(NextResponse.json(access), req, sessionToken)
})
