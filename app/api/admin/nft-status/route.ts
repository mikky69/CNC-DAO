import { api } from "@/convex/_generated/api"
import { HttpError, convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { syncStatuses } from "@/lib/server/mint"

export const runtime = "nodejs"

type Body = { kind: "clan" | "certificate"; asset: string; action: string; reasonCode: number; caseRef: string }

/**
 * Revoke, restore or change the lifecycle status of an NFT. Convex checks the
 * caller's capability and the transition, then the status is written to the
 * Core asset. If that write fails, the reconciler retries it.
 */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env)
  const { kind, asset, action, reasonCode, caseRef } = await jsonBody<Body>(req)
  const c = convex(env)
  const base = { sessionToken: user.sessionToken, asset, reasonCode, caseRef }
  let status: string
  if (kind === "clan") {
    if (action !== "revoke" && action !== "restore") throw new HttpError(400, "Invalid action")
    status = (await c.mutation(api.clan.setStatus, { ...base, action })).status
  } else if (kind === "certificate") {
    status = (await c.mutation(api.certificates.setStatus, { ...base, action })).status
  } else throw new HttpError(400, "Invalid kind")
  try {
    await syncStatuses(env, c, asset)
    return { status, onChain: true }
  } catch (e) {
    console.error("[nft-status] on-chain update deferred", e)
    return { status, onChain: false }
  }
})
