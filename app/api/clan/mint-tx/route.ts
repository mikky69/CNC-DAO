import { PublicKey } from "@solana/web3.js"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { HttpError, convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { loadAttestor } from "@/lib/server/identity"
import { buildClanMintTx, programs } from "@/lib/server/solana"

export const runtime = "nodejs"

/** Builds the attestor-co-signed mint transaction for a reviewed artwork job. */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env, { wallet: true })
  const { jobId } = await jsonBody<{ jobId: string }>(req)
  const c = convex(env)
  const job = await c.query(api.server.getGenerationJob, { serverSecret: env.serverSecret, jobId: jobId as Id<"generationJobs"> })
  if (!job || job.userId !== user.userId) throw new HttpError(404, "Job not found")
  if (job.status !== "ready" && job.status !== "mint_pending") throw new HttpError(409, `Artwork is ${job.status}, not ready to mint`)
  if (!job.metadataUri?.startsWith("ipfs://")) throw new HttpError(409, "Artwork metadata is not published")

  const p = programs(env.rpcUrl)
  const wallet = new PublicKey(user.wallet!)
  const priceUpdate = process.env.PYTH_SOL_USD_PRICE_ACCOUNT ? new PublicKey(process.env.PYTH_SOL_USD_PRICE_ACCOUNT) : null
  const built = await buildClanMintTx(p, {
    wallet,
    attestor: loadAttestor(env.attestorSecretKey),
    accountHash: user.accountHash,
    categoryId: job.categoryId,
    metadataUri: job.metadataUri,
    priceUpdate,
  })
  const mintRecordId = await c.mutation(api.server.createMintRecord, {
    serverSecret: env.serverSecret,
    kind: "clan",
    userId: user.userId,
    refId: jobId,
    wallet: user.wallet!,
    expectedAccount: built.membership,
    assetAddress: built.badgeMint,
    lastValidBlockHeight: built.lastValidBlockHeight,
  })
  await c.mutation(api.server.updateGenerationJob, { serverSecret: env.serverSecret, jobId: job._id, status: "mint_pending", membershipPda: built.membership })
  return { mintRecordId, transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, membership: built.membership, badgeMint: built.badgeMint }
})
