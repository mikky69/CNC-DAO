import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import type { QueryCtx } from "./_generated/server"
import type { Doc, Id } from "./_generated/dataModel"
import { bytesToHex, getViewer, hasCapability, randomHex, rateLimit, requireCapability, requireViewer, sha256Hex } from "./lib/auth"
import { bumpStat } from "./lib/stats"
import { activeLinkForUser, consumeChallenge, issueChallenge } from "./wallets"
import { locationCommitment, treeIdBytes } from "../lib/solana/identifiers"

/** Distinct Nature Heroes that must agree before a tree is verified (or rejected). */
export const REQUIRED_VOTES = 2

/**
 * Tree registry and Nature Hero verification.
 *
 * Verification is enforced HERE, not on chain: Metaplex Core knows nothing
 * about reviewers. Each vote is a message signed by the hero's linked wallet
 * and kept with its signature, so any vote can be re-checked later. No
 * function lets a user or admin set `status` directly.
 */

/** Public location precision: 1 decimal place (~11 km). See docs/NATURRE_BLOCKCHAIN_INTEGRATION_GUIDE.md. */
export const PUBLIC_COORD_DECIMALS = 1

export function coarse(n: number) {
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
    treeIdBytesHex: tree.treeIdBytesHex,
    approvalsCount: tree.approvalsCount,
    rejectionsCount: tree.rejectionsCount,
    verifiedAt: tree.verifiedAt,
    nftAssetAddress: tree.nftAssetAddress,
    certificateId: tree.certificateId,
    certificateStatus: tree.certificateStatus,
    registrationStatus: tree.registrationStatus,
    mintTx: tree.mintTx,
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
    replacesTreeId: tree.replacesTreeId,
    replacedByTreeId: tree.replacedByTreeId,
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
    if (args.plantingDate !== undefined) {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(args.plantingDate) ? Date.parse(args.plantingDate) : NaN
      // One day of slack for time zones ahead of UTC.
      if (Number.isNaN(day) || day > Date.now() + 24 * 60 * 60 * 1000) throw new ConvexError("Enter a valid planting date that is not in the future")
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
    return rows.filter((t) => t.status !== "rejected").map(toPublicTree)
  },
})

/**
 * Reviewer queue with precise coordinates and the viewer's own vote state.
 * A verified tree comes back as pending if a Hero who approved it was removed.
 */
export const listPending = query({
  args: { sessionToken: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireCapability(ctx, args.sessionToken, "tree:review")
    const byStatus = (status: "pending" | "verified") => ctx.db.query("trees").withIndex("by_status", (q) => q.eq("status", status)).order("desc").collect()
    const rows = await byStatus("pending")
    for (const t of await byStatus("verified")) if (await lacksApprovals(ctx, t)) rows.push(t)
    const mine = await ctx.db.query("validations").withIndex("by_validatorId", (q) => q.eq("validatorId", user._id)).collect()
    const voted = new Set(mine.map((m) => m.treeId))
    return rows
      .filter((t) => t.registrationStatus === "submitted")
      .map((t) => ({ ...toPrivateTree(t), status: "pending" as const, isOwn: t.userId === user._id, alreadyReviewed: voted.has(t._id) }))
  },
})

// ─── Nature Hero votes ──────────────────────────────────

/** Loads the tree and hero and applies every voting rule. Used when a vote is requested and again when it is cast. */
async function assertMayVote(ctx: QueryCtx, sessionToken: string, treeId: Id<"trees">) {
  const { user } = await requireCapability(ctx, sessionToken, "tree:review")
  if (user.role !== "nature_hero") throw new ConvexError("Only Nature Heroes can vote on trees")
  const link = await activeLinkForUser(ctx, user._id)
  if (!link) throw new ConvexError("Link your wallet before reviewing trees")
  const tree = await ctx.db.get(treeId)
  if (!tree || tree.registrationStatus !== "submitted") throw new ConvexError("This tree has not been submitted for review")
  if (tree.status !== "pending" && !(await lacksApprovals(ctx, tree))) throw new ConvexError("This tree is no longer pending")
  if (tree.userId === user._id || tree.walletAddress === link.wallet) throw new ConvexError("You cannot review your own tree")
  const votes = await ctx.db.query("validations").withIndex("by_treeId", (q) => q.eq("treeId", treeId)).collect()
  if (votes.some((x) => x.validatorId === user._id || x.validatorWallet === link.wallet)) {
    throw new ConvexError("You have already reviewed this tree")
  }
  return { user, wallet: link.wallet, tree, votes }
}

/** Step 1: returns the exact text the hero signs. Free, no transaction. */
export const requestReview = mutation({
  args: { sessionToken: v.string(), treeId: v.id("trees"), approve: v.boolean(), notes: v.string() },
  handler: async (ctx, args) => {
    const { user, wallet, tree } = await assertMayVote(ctx, args.sessionToken, args.treeId)
    const notes = args.notes.trim()
    if (!notes) throw new ConvexError("Add your field verification notes")
    if (notes.length > 2000) throw new ConvexError("Notes are too long (max 2000 characters)")
    const details = [
      `Decision: ${args.approve ? "APPROVE" : "REJECT"}`,
      `Tree ID: ${tree.treeIdBytesHex}`,
      `Evidence hash: ${tree.evidenceHashHex}`,
      `Notes hash: ${await sha256Hex(notes)}`,
    ]
    const c = await issueChallenge(ctx, "review", wallet, user._id, { treeId: args.treeId, approve: args.approve, notes, details })
    return { ...c, wallet }
  },
})

/** Step 2: verifies the signature, records the vote and applies the two-hero rule. */
export const submitReview = mutation({
  args: { sessionToken: v.string(), treeId: v.id("trees"), nonce: v.string(), signature: v.string() },
  handler: async (ctx, args) => {
    const { user, wallet, tree, votes } = await assertMayVote(ctx, args.sessionToken, args.treeId)
    const challenge = await consumeChallenge(ctx, { purpose: "review", wallet, nonce: args.nonce, signature: args.signature, userId: user._id })
    if (challenge.review?.treeId !== args.treeId) throw new ConvexError("This signature is for another tree")
    const { approve, notes } = challenge.review
    const now = new Date().toISOString()
    await ctx.db.insert("validations", {
      treeId: args.treeId,
      validatorId: user._id,
      validatorWallet: wallet,
      approved: approve,
      decision: approve ? "approve" : "reject",
      notes,
      signedMessage: challenge.message,
      signature: args.signature,
      createdAt: now,
    })
    const approvalsCount = (await countingApprovals(ctx, tree)).length
    const rejectionsCount = votes.filter((x) => !x.approved).length + (approve ? 0 : 1)
    const status = approvalsCount >= REQUIRED_VOTES ? "verified" : rejectionsCount >= REQUIRED_VOTES ? "rejected" : "pending"
    await ctx.db.patch(tree._id, { approvalsCount, rejectionsCount, status, verifiedAt: status === "verified" ? now : undefined })
    for (const s of ["pending", "verified"] as const) {
      const delta = Number(status === s) - Number(tree.status === s)
      if (delta) await bumpStat(ctx, `${s}_trees`, delta)
    }
    return { status, approvalsCount, rejectionsCount }
  },
})

/**
 * Approvals that count towards a certificate right now: signed votes by
 * distinct accounts that are still active Nature Heroes and are not the planter.
 */
export async function countingApprovals(ctx: QueryCtx, tree: Doc<"trees">) {
  const votes = await ctx.db.query("validations").withIndex("by_treeId", (q) => q.eq("treeId", tree._id)).collect()
  const valid = new Map<string, Doc<"validations">>()
  for (const vote of votes) {
    if (!vote.approved || !vote.signature || vote.validatorId === tree.userId) continue
    const hero = await ctx.db.get(vote.validatorId)
    if (hero?.role !== "nature_hero" || hero.isActive === false || hero.deactivatedAt) continue
    valid.set(vote.validatorId, vote)
  }
  return [...valid.values()]
}

/** Verified by vote, but a Hero who approved it has since been removed. */
const lacksApprovals = async (ctx: QueryCtx, tree: Doc<"trees">) =>
  tree.status === "verified" && (await countingApprovals(ctx, tree)).length < REQUIRED_VOTES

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
    if (tree.registrationStatus && tree.registrationStatus !== "draft") {
      throw new ConvexError("Evidence is locked once the tree is submitted for review")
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
