import { sha256 } from "@noble/hashes/sha256"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { HttpError, convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { buildPrompt, categoryArt, loadTemplates, pickTraits } from "@/lib/server/artwork"
import { ImageGenDisabledError, imageProvider, validateGeneratedImage } from "@/lib/server/imagegen"
import { IpfsDisabledError, ipfsProvider } from "@/lib/server/ipfs"
import { buildClanMetadata } from "@/lib/server/metadata"
import { programs } from "@/lib/server/solana"
import * as P from "@/lib/solana/pdas"

export const runtime = "nodejs"
export const maxDuration = 180

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex")

/**
 * Generates Clan Identity artwork from the owner-approved templates, pins the
 * image and metadata to IPFS and queues it for review. Refuses (no mock art)
 * when the image provider, IPFS or the template assignment is not configured.
 */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env)
  const { categoryId } = await jsonBody<{ categoryId: number }>(req)
  if (!Number.isInteger(categoryId) || categoryId < 0 || categoryId > 65535) throw new HttpError(400, "Invalid category")

  // Configuration gates run BEFORE any paid provider call.
  const art = categoryArt(categoryId)
  const images = imageProvider(env)
  const ipfs = ipfsProvider(env)
  if (!images.enabled || env.imageGen.provider === "disabled") throw new ImageGenDisabledError()
  if (!ipfs.enabled) throw new IpfsDisabledError()

  const p = programs(env.rpcUrl)
  const category = await p.clan.account.clanCategory.fetchNullable(P.clanCategoryPda(p.clan.programId, categoryId))
  if (!category || !category.enabled) throw new HttpError(409, "This clan is not open")
  if (category.minted >= category.maxSupply) throw new HttpError(409, "This clan is fully minted")
  if (await p.connection.getAccountInfo(P.membershipPda(p.clan.programId, user.accountHash, categoryId))) {
    throw new HttpError(409, "You already hold this Clan Identity")
  }

  const templates = await loadTemplates(art)
  const seed = sha256(new TextEncoder().encode(`${user.accountHashHex}:${categoryId}:${Date.now()}`))
  const traits = pickTraits(seed)
  const prompt = buildPrompt(art, traits)
  const c = convex(env)
  const jobId = (await c.mutation(api.server.createGenerationJob, {
    serverSecret: env.serverSecret,
    userId: user.userId,
    categoryId,
    character: art.name,
    provider: images.name,
    model: images.model,
    templateSources: art.templates.map((t) => t.sha256),
    traits: JSON.stringify(traits),
    prompt,
    costEstimateUsd: env.imageGen.costEstimateUsd,
    maxActivePerUser: 1,
    maxPerDay: env.imageGen.maxPerUserPerDay,
  })) as Id<"generationJobs">

  const update = (status: string, extra: Record<string, unknown> = {}) =>
    c.mutation(api.server.updateGenerationJob, { serverSecret: env.serverSecret, jobId, status, ...extra })

  try {
    await update("generating")
    const out = await images.generate({ prompt, references: templates, size: "1024x1024", traits, seed, clan: art.name } as Parameters<typeof images.generate>[0])
    const realisedTraits = out.appliedTraits ?? traits
    await update("validating")
    validateGeneratedImage(out.bytes)
    const imageSha = hex(sha256(out.bytes))
    await update("uploading", { imageSha256: imageSha })

    const image = await ipfs.uploadFile(out.bytes, `naturre-clan-${categoryId}-${jobId}.png`, out.contentType)
    await c.mutation(api.server.recordIpfsUpload, { serverSecret: env.serverSecret, cid: image.cid, kind: "image", sha256: image.sha256, size: image.size, provider: image.provider, pinStatus: "pinned", refType: "generationJob", refId: jobId })
    const metadata = buildClanMetadata({
      categoryId,
      categoryName: category.name,
      symbol: category.symbol,
      guardianTitle: category.guardianTitle,
      imageCid: image.cid,
      imageSha256: imageSha,
      traits: realisedTraits,
      provenance: { jobId, provider: out.provider, model: out.model, templateSha256: art.templates.map((t) => t.sha256), generatedAt: new Date().toISOString() },
    })
    const meta = await ipfs.uploadJson(metadata, `naturre-clan-${categoryId}-${jobId}`)
    await c.mutation(api.server.recordIpfsUpload, { serverSecret: env.serverSecret, cid: meta.cid, kind: "metadata", sha256: meta.sha256, size: meta.size, provider: meta.provider, pinStatus: "pinned", refType: "generationJob", refId: jobId })
    const next = env.clanArtReviewRequired ? "awaiting_review" : "ready"
    await update(next, { imageCid: image.cid, metadataCid: meta.cid, metadataUri: meta.uri })
    return { jobId, status: next, imageCid: image.cid, metadataUri: meta.uri }
  } catch (e) {
    await update("failed", { error: (e as Error).message.slice(0, 500) }).catch(() => {})
    throw e
  }
})
