import { NextResponse } from "next/server"
import { api } from "@/convex/_generated/api"
import { HttpError, convex, jsonBody, route } from "@/lib/server/context"
import { accessTokenFor, assertSameOrigin, setSessionCookie } from "@/lib/server/session"

export const runtime = "nodejs"

/** Wallet sign-in: the signed single-use challenge is verified by Convex (ed25519). */
export const POST = route(async (req, env) => {
  assertSameOrigin(req, env)
  const { wallet, nonce, signature } = await jsonBody<{ wallet: string; nonce: string; signature: string }>(req)
  if (![wallet, nonce, signature].every((x) => typeof x === "string" && x.length > 0)) throw new HttpError(400, "Invalid wallet sign-in")
  const res = await convex(env).mutation(api.wallets.verifyLogin, { wallet, nonce, signature })
  const access = await accessTokenFor(env, res.sessionToken)
  if (!access) throw new HttpError(500, "Could not start session")
  return setSessionCookie(NextResponse.json(access), req, res.sessionToken, res.expiresAt)
})
