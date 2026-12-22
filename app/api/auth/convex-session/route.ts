import { getServerSession } from "next-auth"
import { NextResponse } from "next/server"
import { authOptions } from "@/lib/auth"
import { api } from "@/convex/_generated/api"
import { HttpError, convex, route } from "@/lib/server/context"
import { accessTokenFor, assertSameOrigin, setSessionCookie } from "@/lib/server/session"

/**
 * Exchanges a verified Google (next-auth) session for a Naturre session.
 * The email comes from the server-verified OAuth session, never the client.
 * The session token is set as an httpOnly cookie; the page gets an access token.
 */
export const POST = route(async (req, env) => {
  assertSameOrigin(req, env)
  const session = await getServerSession(authOptions)
  const email = session?.user?.email
  if (!email) throw new HttpError(401, "No OAuth session")
  const res = await convex(env).mutation(api.users.oauthSignIn, {
    serverSecret: env.serverSecret,
    provider: "google",
    email,
    name: session.user?.name ?? undefined,
    image: session.user?.image ?? undefined,
  })
  const access = await accessTokenFor(env, res.sessionToken)
  if (!access) throw new HttpError(500, "Could not start session")
  return setSessionCookie(NextResponse.json(access), req, res.sessionToken, res.expiresAt)
})
