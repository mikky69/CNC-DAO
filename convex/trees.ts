import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import type { Doc } from "./_generated/dataModel"
import { bytesToHex, getViewer, hasCapability, randomHex, rateLimit, requireCapability, requireViewer } from "./lib/auth"
import { locationCommitment, treeIdBytes } from "../lib/solana/identifiers"

/**
 * Off-chain tree registry.
 *
 * Authority split:
 *  - Convex holds the private registration (precise GPS, salt, evidence files)
 *    and a CACHE of on-chain state written by the indexer (convex/sync.ts).
 *  - Verification status, approvals and certificate issuance are on-chain
 *    facts. There is deliberately no mutation that lets a user or admin set
 *    `status` to verified/minted from the browser.
 */

/** Public location precision: 1 decimal place (~11 km). See docs/privacy-location.md. */
export const PUBLIC_COORD_DECIMALS = 1

function coarse(n: number) {
  const f = 10 ** PUBLIC_COORD_DECIMALS
  return Math.round(n * f) / f
}

function uuidV4(): string {
  const h = randomHex(16).split("")
  h[12] = "4"
  h[16] = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16)
  const s = h.join("")
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`
}

/** Fields safe for anyone. Precise coordinates, salt and owner user id are removed. */
export function toPublicTree(tree: Doc<"trees">) {
  return {
    _id: tree._id,
    walletAddress: tree.walletAddress,
    name: tree.name,
    species: tree.species,
    location: tree.location,
    lat: coarse(tree.lat),
    lng: coarse(tree.lng),
    locationPrecision: "coarse" as const,
    imageUrl: tree.imageUrl,
    status: tree.status,
    createdAt: tree.createdAt,
    plantingDate: tree.plantingDate,
    community: tree.community,
    onChainStatus: tree.onChainStatus,
    onChainPda: tree.onChainPda,
    treeIdBytesHex: tree.treeIdBytesHex,
    approvalsCount: tree.approvalsCount,
    rejectionsCount: tree.rejectionsCount,
    verifiedAt: tree.verifiedAt,
    nftAssetAddress: tree.nftAssetAddress,
    certificateId: tree.certificateId,
    certificateStatus: tree.certificateStatus,
    registrationStatus: tree.registrationStatus,
  }
}

/** Owner / reviewer view: precise coordinates, never the salt. */
export function toPrivateTree(tree: Doc<"trees">) {
  return {
    ...toPublicTree(tree),
    lat: tree.lat,
    lng: tree.lng,
    locationPrecision: "precise" as const,
    treeUuid: tree.treeUuid,
    evidenceHashHex: tree.evidenceHashHex,
    locationCommitmentHex: tree.locationCommitmentHex,
    submissionTx: tree.submissionTx,
    mintTx: tree.mintTx,
    certificatePda: tree.certificatePda,
    replacesTreePda: tree.replacesTreePda,
    replacedByTreePda: tree.replacedByTreePda,
  }
}

export const register = mutation({
  args: {
    sessionToken: v.string(),
    name: v.string(),
    species: v.string(),
    location: v.string(),
    lat: v.number(),
    lng: v.number(),
    imageUrl: v.optional(v.string()),
    plantingDate: v.optional(v.string()),
    community: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireCapability(ctx, args.sessionToken, "tree:register")
    if (!Number.isFinite(args.lat) || args.lat < -90 || args.lat > 90) throw new ConvexError("Invalid latitude")
    if (!Number.isFinite(args.lng) || args.lng < -180 || args.lng > 180) throw new ConvexError("Invalid longitude")
    for (const [k, max] of [["name", 120], ["species", 120], ["location", 200]] as const) {
      if (!args[k].trim() || args[k].length > max) throw new ConvexError(`Invalid ${k}`)
    }
    if (args.imageUrl && args.imageUrl.length > 2_000_000) throw new ConvexError("Image is too large")
    await rateLimit(ctx, `tree:register:${user._id}`, 50, 24 * 60 * 60 * 1000)

    const treeUuid = uuidV4()
    const locationSalt = randomHex(16)
    const id = await ctx.db.insert("trees", {
      userId: user._id,
      walletAddress: user.walletAddress ?? `user:${user._id}`,
      name: args.name.trim(),
      species: args.species.trim(),
      location: args.location.trim(),
      lat: args.lat,
      lng: args.lng,
      imageUrl: args.imageUrl,
      plantingDate: args.plantingDate,
      community: args.community,
      status: "pending",
      registrationStatus: "draft",
      treeUuid,
      treeIdBytesHex: bytesToHex(treeIdBytes(treeUuid)),
      locationSalt,
      locationCommitmentHex: bytesToHex(locationCommitment(args.lat, args.lng, locationSalt)),
      createdAt: new Date().toISOString(),
    })
    const tree = await ctx.db.get(id)
    return tree ? toPrivateTree(tree) : null
  },
})

export const listMine = query({
  args: { sessionToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return []
    const rows = await ctx.db
      .query("trees")
      .withIndex("by_userId", (q) => q.eq("userId", viewer.user._id))
      .order("desc")
      .collect()
    return rows.map(toPrivateTree)
  },
})

/** Public map / gallery feed. Coordinates are coarsened server-side. */
export const listAll = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("trees").order("desc").collect()
    return rows.map(toPublicTree)
  },
})

export const getPublic = query({
  args: { treeId: v.id("trees") },
  handler: async (ctx, args) => {
    const tree = await ctx.db.get(args.treeId)
    return tree ? toPublicTree(tree) : null
  },
})

/** Reviewer queue: trees submitted on-chain and still pending. */
export const listPending = query({
  args: { sessionToken: v.string() },
  handler: async (ctx, args) => {
    await requireCapability(ctx, args.sessionToken, "tree:review")
    const rows = await ctx.db
      .query("trees")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .order("desc")
      .collect()
    return rows.map(toPrivateTree)
  },
})

/** Precise record for the owner or a reviewer. */
export const getPrivate = query({
  args: { sessionToken: v.string(), treeId: v.id("trees") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx, args.sessionToken)
    const tree = await ctx.db.get(args.treeId)
    if (!tree) return null
    if (tree.userId !== viewer.user._id && !hasCapability(viewer, "tree:review")) {
      throw new ConvexError("Forbidden")
    }
    return toPrivateTree(tree)
  },
})

// ─── Private evidence ───────────────────────────────────

const ALLOWED_EVIDENCE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic"]
const MAX_EVIDENCE_BYTES = 15 * 1024 * 1024
const MAX_EVIDENCE_FILES = 10

export const generateEvidenceUploadUrl = mutation({
  args: { sessionToken: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireCapability(ctx, args.sessionToken, "tree:register")
    await rateLimit(ctx, `evidence:upload:${user._id}`, 60, 60 * 60 * 1000)
    return ctx.storage.generateUploadUrl()
  },
})

/**
 * Attaches an uploaded file as private evidence. The SHA-256 is taken from
 * Convex storage metadata (computed server-side on upload), never from the
 * client, and the same file may not back two trees.
 */
export const attachEvidence = mutation({
  args: { sessionToken: v.string(), treeId: v.id("trees"), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const { user } = await requireCapability(ctx, args.sessionToken, "tree:register")
    const tree = await ctx.db.get(args.treeId)
    if (!tree || tree.userId !== user._id) throw new ConvexError("Tree not found")
    if (tree.registrationStatus && tree.registrationStatus !== "draft" && tree.registrationStatus !== "failed") {
      throw new ConvexError("Evidence is locked once the tree is submitted on-chain")
    }
    const meta = await ctx.db.system.get(args.storageId)
    if (!meta) throw new ConvexError("Upload not found")
    if (!meta.contentType || !ALLOWED_EVIDENCE_TYPES.includes(meta.contentType)) {
      await ctx.storage.delete(args.storageId)
      throw new ConvexError("Evidence must be a JPEG, PNG, WebP or HEIC image")
    }
    if (meta.size > MAX_EVIDENCE_BYTES) {
      await ctx.storage.delete(args.storageId)
      throw new ConvexError("Evidence file is too large (max 15 MB)")
    }
    const sha256 = base64ToHex(meta.sha256)
    const dup = await ctx.db
      .query("treeEvidence")
      .withIndex("by_sha256", (q) => q.eq("sha256", sha256))
      .first()
    if (dup) {
      await ctx.storage.delete(args.storageId)
      throw new ConvexError("This photo has already been used as evidence")
    }
    const existing = await ctx.db
      .query("treeEvidence")
      .withIndex("by_treeId", (q) => q.eq("treeId", args.treeId))
      .collect()
    if (existing.length >= MAX_EVIDENCE_FILES) throw new ConvexError("Too many evidence files")
    await ctx.db.insert("treeEvidence", {
      treeId: args.treeId,
      userId: user._id,
      kind: "photo",
      storageId: args.storageId,
      sha256,
      contentType: meta.contentType,
      size: meta.size,
      createdAt: new Date().toISOString(),
    })
    return { sha256 }
  },
})

/** Evidence list (with short-lived URLs) for the owner or a reviewer only. */
export const listEvidence = query({
  args: { sessionToken: v.string(), treeId: v.id("trees") },
  handler: async (ctx, args) => {
    const viewer = await requireViewer(ctx, args.sessionToken)
    const tree = await ctx.db.get(args.treeId)
    if (!tree) return []
    if (tree.userId !== viewer.user._id && !hasCapability(viewer, "tree:review")) throw new ConvexError("Forbidden")
    const rows = await ctx.db
      .query("treeEvidence")
      .withIndex("by_treeId", (q) => q.eq("treeId", args.treeId))
      .collect()
    return Promise.all(
      rows.map(async (r) => ({ _id: r._id, sha256: r.sha256, contentType: r.contentType, size: r.size, url: await ctx.storage.getUrl(r.storageId) })),
    )
  },
})

function base64ToHex(b64: string): string {
  const bin = atob(b64)
  let out = ""
  for (let i = 0; i < bin.length; i++) out += bin.charCodeAt(i).toString(16).padStart(2, "0")
  return out
}
