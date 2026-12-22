/**
 * Functions callable ONLY by the trusted Naturre Next.js server (API routes
 * that hold the attestor key, IPFS and image-provider credentials).
 *
 * Every function requires NATURRE_SERVER_SECRET and fails closed. The browser
 * never sees this secret, so it cannot impersonate the server.
 */
import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import type { Id } from "./_generated/dataModel"
import { assertServerSecret, audit, getViewer, issueAccessToken as issueAccessTokenFor, toPrivateUser } from "./lib/auth"

export const resolveSession = query({
  args: { serverSecret: v.string(), sessionToken: v.string() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return null
    const links = await ctx.db
      .query("walletLinks")
      .withIndex("by_userId", (q) => q.eq("userId", viewer.user._id))
      .collect()
    const active = links.find((l) => l.status === "active")
    return {
      userId: viewer.user._id,
      role: viewer.user.role,
      capabilities: viewer.capabilities,
      wallet: active?.wallet ?? null,
      accountHash: viewer.user.accountHash ?? null,
    }
  },
})

/**
 * Exchanges the cookie-held session token for a short-lived access token that
 * browser code may hold in memory. Called only by the Next.js server.
 */
export const issueAccessToken = query({
  args: { serverSecret: v.string(), sessionToken: v.string() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    if (args.sessionToken.startsWith("at1.")) return null // only real session tokens may mint access tokens
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return null
    const token = await issueAccessTokenFor(viewer.session._id, viewer.session.expiresAt)
    return { ...token, user: toPrivateUser(viewer.user) }
  },
})

/** Stores the HMAC identity hash. It is deterministic, so it may be set once and never changed. */
export const setAccountHash = mutation({
  args: { serverSecret: v.string(), userId: v.id("users"), accountHash: v.string() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    if (!/^[0-9a-f]{64}$/.test(args.accountHash)) throw new ConvexError("Invalid account hash")
    const user = await ctx.db.get(args.userId)
    if (!user) throw new ConvexError("User not found")
    if (user.accountHash && user.accountHash !== args.accountHash) {
      throw new ConvexError("Account hash mismatch: ACCOUNT_HASH_PEPPER changed?")
    }
    if (!user.accountHash) await ctx.db.patch(args.userId, { accountHash: args.accountHash })
    return true
  },
})

// ─── Trees ──────────────────────────────────────────────

export const getTreeForChain = query({
  args: { serverSecret: v.string(), userId: v.id("users"), treeId: v.id("trees") },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const tree = await ctx.db.get(args.treeId)
    if (!tree || tree.userId !== args.userId) return null
    const evidence = await ctx.db
      .query("treeEvidence")
      .withIndex("by_treeId", (q) => q.eq("treeId", args.treeId))
      .collect()
    return {
      _id: tree._id,
      treeUuid: tree.treeUuid ?? null,
      treeIdBytesHex: tree.treeIdBytesHex ?? null,
      locationCommitmentHex: tree.locationCommitmentHex ?? null,
      name: tree.name,
      species: tree.species,
      location: tree.location,
      lat: tree.lat,
      lng: tree.lng,
      plantingDate: tree.plantingDate ?? null,
      community: tree.community ?? null,
      onChainPda: tree.onChainPda ?? null,
      onChainStatus: tree.onChainStatus ?? null,
      registrationStatus: tree.registrationStatus ?? null,
      certificatePda: tree.certificatePda ?? null,
      replacesTreePda: tree.replacesTreePda ?? null,
      evidence: evidence.filter((e) => e.kind === "photo").map((e) => ({ sha256: e.sha256, contentType: e.contentType, size: e.size })),
    }
  },
})

export const markTreeRegistrationBuilt = mutation({
  args: {
    serverSecret: v.string(),
    treeId: v.id("trees"),
    metadataCid: v.string(),
    evidenceHashHex: v.string(),
    treePda: v.string(),
    replacesTreePda: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const tree = await ctx.db.get(args.treeId)
    if (!tree) throw new ConvexError("Tree not found")
    if (tree.registrationStatus === "registered") throw new ConvexError("Tree already registered on-chain")
    // onChainPda is only set by the indexer after the chain confirms it.
    await ctx.db.patch(args.treeId, {
      publicMetadataCid: args.metadataCid,
      evidenceHashHex: args.evidenceHashHex,
      replacesTreePda: args.replacesTreePda,
      registrationStatus: "tx_pending",
    })
    return true
  },
})

// ─── Mint records & certificate number reservation ──────

const mintKind = v.union(v.literal("clan"), v.literal("certificate"), v.literal("tree_registration"))

export const createMintRecord = mutation({
  args: {
    serverSecret: v.string(),
    kind: mintKind,
    userId: v.id("users"),
    refId: v.string(),
    wallet: v.string(),
    expectedAccount: v.string(),
    assetAddress: v.optional(v.string()),
    lastValidBlockHeight: v.number(),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const now = new Date().toISOString()
    const { serverSecret: _s, ...rest } = args
    return ctx.db.insert("mintRecords", { ...rest, status: "built", createdAt: now, updatedAt: now })
  },
})

/**
 * Serialises certificate builds so the Certificate ID embedded in IPFS
 * metadata matches the on-chain sequential counter. Only one certificate
 * transaction may be outstanding at a time; the lock lapses when its
 * blockhash expires (the transaction can then never land).
 */
export const reserveCertificateNumber = mutation({
  args: {
    serverSecret: v.string(),
    userId: v.id("users"),
    treeId: v.id("trees"),
    wallet: v.string(),
    expectedAccount: v.string(),
    assetAddress: v.string(),
    onChainCertificateCount: v.number(),
    currentBlockHeight: v.number(),
    lastValidBlockHeight: v.number(),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const outstanding = [
      ...(await ctx.db.query("mintRecords").withIndex("by_status", (q) => q.eq("status", "built")).collect()),
      ...(await ctx.db.query("mintRecords").withIndex("by_status", (q) => q.eq("status", "submitted")).collect()),
    ].filter((r) => r.kind === "certificate")
    const now = new Date().toISOString()
    for (const r of outstanding) {
      if ((r.lastValidBlockHeight ?? 0) < args.currentBlockHeight) {
        await ctx.db.patch(r._id, { status: "expired", updatedAt: now })
      } else {
        throw new ConvexError("Another certificate is being issued. Please retry in about a minute.")
      }
    }
    const reservedNumber = args.onChainCertificateCount + 1
    const id = await ctx.db.insert("mintRecords", {
      kind: "certificate",
      userId: args.userId,
      refId: String(args.treeId),
      wallet: args.wallet,
      expectedAccount: args.expectedAccount,
      assetAddress: args.assetAddress,
      status: "built",
      lastValidBlockHeight: args.lastValidBlockHeight,
      reservedNumber,
      createdAt: now,
      updatedAt: now,
    })
    return { mintRecordId: id, reservedNumber }
  },
})

export const getMintRecord = query({
  args: { serverSecret: v.string(), mintRecordId: v.id("mintRecords") },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    return ctx.db.get(args.mintRecordId)
  },
})

export const updateMintRecord = mutation({
  args: {
    serverSecret: v.string(),
    mintRecordId: v.id("mintRecords"),
    status: v.union(v.literal("submitted"), v.literal("confirmed"), v.literal("failed"), v.literal("expired")),
    txSignature: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const rec = await ctx.db.get(args.mintRecordId)
    if (!rec) throw new ConvexError("Mint record not found")
    if (rec.status === "confirmed") return rec._id
    await ctx.db.patch(args.mintRecordId, {
      status: args.status,
      txSignature: args.txSignature ?? rec.txSignature,
      error: args.error,
      updatedAt: new Date().toISOString(),
    })
    if (args.status === "failed" && rec.kind === "tree_registration") {
      await ctx.db.patch(rec.refId as Id<"trees">, { registrationStatus: "failed" })
    }
    return rec._id
  },
})

// ─── Artwork generation jobs ────────────────────────────

export const createGenerationJob = mutation({
  args: {
    serverSecret: v.string(),
    userId: v.id("users"),
    categoryId: v.number(),
    character: v.string(),
    provider: v.string(),
    model: v.string(),
    templateSources: v.array(v.string()),
    traits: v.string(),
    prompt: v.string(),
    costEstimateUsd: v.optional(v.number()),
    maxActivePerUser: v.number(),
    maxPerDay: v.number(),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const mine = await ctx.db
      .query("generationJobs")
      .withIndex("by_userId", (q) => q.eq("userId", args.userId))
      .collect()
    if (mine.some((j) => j.categoryId === args.categoryId && j.status === "minted")) {
      throw new ConvexError("You already hold this Clan Identity")
    }
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000
    if (mine.filter((j) => new Date(j.createdAt).getTime() > dayAgo).length >= args.maxPerDay) {
      throw new ConvexError("Daily artwork generation limit reached. Please try again tomorrow.")
    }
    const active = mine.filter((j) => !["failed", "rejected", "minted"].includes(j.status))
    if (active.length >= args.maxActivePerUser) {
      throw new ConvexError("You already have an artwork in progress. Finish or discard it first.")
    }
    const now = new Date().toISOString()
    const { serverSecret: _s, maxActivePerUser: _m, maxPerDay: _d, ...rest } = args
    return ctx.db.insert("generationJobs", {
      ...rest,
      status: "queued",
      attempt: mine.filter((j) => j.categoryId === args.categoryId).length + 1,
      createdAt: now,
      updatedAt: now,
    })
  },
})

export const updateGenerationJob = mutation({
  args: {
    serverSecret: v.string(),
    jobId: v.id("generationJobs"),
    status: v.string(),
    imageSha256: v.optional(v.string()),
    imageStorageId: v.optional(v.id("_storage")),
    imageCid: v.optional(v.string()),
    metadataCid: v.optional(v.string()),
    metadataUri: v.optional(v.string()),
    membershipPda: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const job = await ctx.db.get(args.jobId)
    if (!job) throw new ConvexError("Job not found")
    if (args.imageSha256) {
      const dup = await ctx.db
        .query("generationJobs")
        .withIndex("by_imageSha256", (q) => q.eq("imageSha256", args.imageSha256))
        .first()
      if (dup && dup._id !== args.jobId) throw new ConvexError("Duplicate artwork detected")
    }
    const { serverSecret: _s, jobId: _j, ...patch } = args
    await ctx.db.patch(args.jobId, { ...patch, updatedAt: new Date().toISOString() })
    return true
  },
})

export const getGenerationJob = query({
  args: { serverSecret: v.string(), jobId: v.id("generationJobs") },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    return ctx.db.get(args.jobId)
  },
})

export const recordIpfsUpload = mutation({
  args: {
    serverSecret: v.string(),
    cid: v.string(),
    kind: v.string(),
    sha256: v.string(),
    size: v.number(),
    provider: v.string(),
    pinStatus: v.string(),
    refType: v.optional(v.string()),
    refId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const { serverSecret: _s, ...row } = args
    return ctx.db.insert("ipfsUploads", { ...row, createdAt: new Date().toISOString() })
  },
})

export const serverAudit = mutation({
  args: {
    serverSecret: v.string(),
    actorUserId: v.optional(v.id("users")),
    actor: v.string(),
    action: v.string(),
    targetType: v.optional(v.string()),
    targetId: v.optional(v.string()),
    details: v.optional(v.string()),
    txSignature: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    await audit(ctx, {
      actorUserId: args.actorUserId,
      actor: args.actor,
      action: args.action,
      targetType: args.targetType,
      targetId: args.targetId,
      details: args.details ? { raw: args.details } : undefined,
      txSignature: args.txSignature,
    })
    return true
  },
})
