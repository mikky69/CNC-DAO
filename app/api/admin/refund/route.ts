import { HttpError, convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { confirmRefund, prepareRefund } from "@/lib/server/refund"

export const runtime = "nodejs"

type Body = { asset: string; reasonCode?: number; caseRef?: string; confirm?: boolean }

/** Prepares a refund for the treasury wallet to sign, or (`confirm`) reads its outcome from chain. */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env)
  const { asset, reasonCode, caseRef, confirm } = await jsonBody<Body>(req)
  if (typeof asset !== "string") throw new HttpError(400, "Invalid asset")
  if (confirm) return confirmRefund(env, convex(env), user.sessionToken, asset)
  return prepareRefund(env, convex(env), user.sessionToken, asset, Number(reasonCode), String(caseRef ?? ""))
})
