import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { HttpError, convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { prepareMint } from "@/lib/server/mint"

export const runtime = "nodejs"

/** Builds the Clan Identity mint for a reviewed artwork. The user's wallet still has to sign it. */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env, { wallet: true })
  const { jobId } = await jsonBody<{ jobId: string }>(req)
  const c = convex(env)
  const job = await c.query(api.server.getGenerationJob, { serverSecret: env.serverSecret, jobId: jobId as Id<"generationJobs"> })
  if (!job || job.userId !== user.userId) throw new HttpError(404, "Artwork not found")
  if (job.status !== "ready" || !job.metadataUri) throw new HttpError(409, "This artwork is not ready to mint")
  const clan = await c.query(api.server.checkClanEligibility, { serverSecret: env.serverSecret, userId: user.userId, categoryId: job.categoryId })
  return prepareMint(env, c, user, {
    kind: "clan",
    refId: jobId,
    categoryId: job.categoryId,
    entitlement: `${user.userId}:${job.categoryId}`,
    name: `${clan.name} Clan Identity`,
    uri: job.metadataUri,
    attributes: [{ key: "clan", value: clan.name }, { key: "status", value: "active" }],
  })
})
