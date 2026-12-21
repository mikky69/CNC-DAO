import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth"
import { api } from "@/convex/_generated/api"
import { HttpError, convex, route } from "@/lib/server/context"

/**
 * Exchanges a verified Google (next-auth) session for a Convex session token.
 * The email comes from the server-verified OAuth session, never the client.
 */
export const POST = route(async (_req, env) => {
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
  return { sessionToken: res.sessionToken, expiresAt: res.expiresAt }
})
