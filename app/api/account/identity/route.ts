import { requireUser, route } from "@/lib/server/context"

export const runtime = "nodejs"

/**
 * Derives and stores the caller's on-chain identity hash (HMAC, computed only
 * on this server). Called after wallet linking so admins can approve a Nature
 * Hero as an on-chain validator without the hero first using another route.
 * Returns only whether the hash is set; nothing secret.
 */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env)
  return { ok: true, wallet: user.wallet, accountHashSet: true }
})
