import { randomBytes } from "node:crypto"
import { sha256 } from "@noble/hashes/sha256"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { HttpError, convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { categoryArt, loadTemplates } from "@/lib/server/artwork"
import { GENERATOR, generateArtwork } from "@/lib/server/generator"
import { IpfsDisabledError, ipfsProvider } from "@/lib/server/ipfs"
import { buildClanMetadata } from "@/lib/server/metadata"

export const runtime = "nodejs"
export const maxDuration = 60

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex")

/** Generates Clan Identity artwork, pins image and metadata to IPFS and queues it for review. */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env)
  const { categoryId } = await jsonBody<{ categoryId: number }>(req)
  if (!Number.isInteger(categoryId)) throw new HttpError(400, "Invalid clan")
  const art = categoryArt(categoryId)
  const ipfs = ipfsProvider(env)
  if (!ipfs.enabled) throw new IpfsDisabledError()
  const c = convex(env)
  const clan = await c.query(api.server.checkClanEligibility, { serverSecret: env.serverSecret, userId: user.userId, categoryId })

  const jobId = (await c.mutation(api.server.createGenerationJob, {
    serverSecret: env.serverSecret,
    userId: user.userId,
    categoryId,
    character: art.name,
    generator: GENERATOR,
    templateSources: art.templates.map((t) => t.sha256),
    maxActivePerUser: 1,
    maxPerDay: env.artworkMaxPerUserPerDay,
  })) as Id<"generationJobs">
  const update = (status: string, extra: Record<string, unknown> = {}) =>
    c.mutation(api.server.updateGenerationJob, { serverSecret: env.serverSecret, jobId, status, ...extra })

  try {
    const [template] = await loadTemplates(art)
    const seed = randomBytes(32)
    const { bytes, traits } = generateArtwork(template.bytes, art.name, seed)
    const imageSha256 = hex(sha256(bytes))
    await update("uploading", { imageSha256, traits: JSON.stringify(traits) }) // rejects a duplicate image

    const record = (up: { cid: string; sha256: string; size: number; provider: string }, kind: string) =>
      c.mutation(api.server.recordIpfsUpload, { serverSecret: env.serverSecret, cid: up.cid, kind, sha256: up.sha256, size: up.size, provider: up.provider, pinStatus: "pinned", refType: "generationJob", refId: jobId })
    const image = await ipfs.uploadFile(bytes, `naturre-clan-${categoryId}-${jobId}.png`, "image/png")
    await record(image, "image")
    const metadata = buildClanMetadata({
      categoryId,
      categoryName: clan.name,
      symbol: clan.symbol,
      guardianTitle: clan.guardianTitle,
      imageCid: image.cid,
      imageSha256,
      traits,
      provenance: { generator: GENERATOR, seed: hex(seed), templateSha256: art.templates.map((t) => t.sha256) },
    })
    const meta = await ipfs.uploadJson(metadata, `naturre-clan-${categoryId}-${jobId}`)
    await record(meta, "metadata")
    const status = env.clanArtReviewRequired ? "awaiting_review" : "ready"
    await update(status, { imageCid: image.cid, metadataUri: meta.uri })
    return { jobId, status, imageCid: image.cid, metadataUri: meta.uri }
  } catch (e: any) {
    const error = "Artwork could not be created. Please try again."
    await update("failed", { error }).catch(() => {})
    if (typeof e?.data === "string") throw e // already a readable message
    console.error("[clan/generate]", e)
    throw new HttpError(502, error)
  }
})
