import "./guard"
import { ConvexHttpClient } from "convex/browser"
import { NextResponse } from "next/server"
import { api } from "../../convex/_generated/api"
import type { Id } from "../../convex/_generated/dataModel"
import { ConfigError, serverEnv, type ServerEnv } from "./env"
import { accountHash, toHex } from "./identity"
import { ChainRuleError } from "./solana"
import { IpfsDisabledError } from "./ipfs"
import { ImageGenDisabledError } from "./imagegen"
import { ArtworkNotApprovedError } from "./artwork"

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message)
  }
}

export type RequestUser = {
  userId: Id<"users">
  role: string
  capabilities: string[]
  wallet: string | null
  accountHash: Uint8Array
  accountHashHex: string
}

export function convex(env: ServerEnv) {
  return new ConvexHttpClient(env.convexUrl)
}

/**
 * Resolves the caller from `Authorization: Bearer <sessionToken>`. Identity is
 * never taken from the request body. The account hash is derived here and
 * persisted once so the indexer can map on-chain records back to users.
 */
export async function requireUser(req: Request, env: ServerEnv, opts: { wallet?: boolean } = {}): Promise<RequestUser> {
  const header = req.headers.get("authorization") ?? ""
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : ""
  if (!token) throw new HttpError(401, "Not authenticated")
  const client = convex(env)
  const s = await client.query(api.server.resolveSession, { serverSecret: env.serverSecret, sessionToken: token })
  if (!s) throw new HttpError(401, "Not authenticated")
  if (opts.wallet && !s.wallet) throw new HttpError(409, "Link a wallet to your account first")
  const hash = accountHash(env.accountHashPepper, s.userId)
  const hex = toHex(hash)
  if (s.accountHash !== hex) {
    await client.mutation(api.server.setAccountHash, { serverSecret: env.serverSecret, userId: s.userId, accountHash: hex })
  }
  return { userId: s.userId, role: s.role, capabilities: s.capabilities, wallet: s.wallet, accountHash: hash, accountHashHex: hex }
}

/** Wraps a route handler with uniform, non-leaky error responses. */
export function route(handler: (req: Request, env: ServerEnv) => Promise<unknown>) {
  return async (req: Request) => {
    let env: ServerEnv
    try {
      env = serverEnv()
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message, code: "config" }, { status: 503 })
    }
    try {
      const body = await handler(req, env)
      return body instanceof NextResponse ? body : NextResponse.json(body)
    } catch (e: any) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status })
      if (e instanceof ChainRuleError) return NextResponse.json({ error: e.message, code: "chain_rule" }, { status: 409 })
      if (e instanceof ConfigError || e instanceof IpfsDisabledError || e instanceof ImageGenDisabledError) {
        return NextResponse.json({ error: e.message, code: "not_configured" }, { status: 503 })
      }
      if (e instanceof ArtworkNotApprovedError) return NextResponse.json({ error: e.message, code: "artwork_not_approved" }, { status: 409 })
      // Convex errors carry user-safe messages in `data`.
      if (typeof e?.data === "string") return NextResponse.json({ error: e.data }, { status: 400 })
      console.error("[api]", e)
      return NextResponse.json({ error: "Internal error" }, { status: 500 })
    }
  }
}

export async function jsonBody<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T
  } catch {
    throw new HttpError(400, "Invalid JSON body")
  }
}
