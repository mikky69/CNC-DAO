/**
 * Functions callable ONLY by the trusted Naturre Next.js server (API routes
 * and scripts that hold the mint authority key and IPFS credentials).
 *
 * Every function requires NATURRE_SERVER_SECRET and fails closed. The browser
 * never sees this secret, so it cannot impersonate the server.
 */
import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import type { Id } from "./_generated/dataModel"
import { assertServerSecret, audit, getViewer, issueAccessToken as issueAccessTokenFor, rateLimit, toPrivateUser } from "./lib/auth"
import { bumpStat } from "./lib/stats"
import { coarse, countingApprovals, REQUIRED_VOTES } from "./trees"
import { activeLinkForUser } from "./wallets"

export const CLAN_MAX_SUPPLY = 2222
export const TOTAL_MAX_SUPPLY = 4444

export const resolveSession = query({
  args: { serverSecret: v.string(), sessionToken: v.string() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const viewer = await getViewer(ctx, args.sessionToken)
    if (!viewer) return null
    return {
      userId: viewer.user._id,
      role: viewer.user.role,
      capabilities: viewer.capabilities,
      wallet: (await activeLinkForUser(ctx, viewer.user._id))?.wallet ?? null,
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

// ─── Trees ──────────────────────────────────────────────

/** Private registration data the server needs to submit a tree. */
export const getTreeForSubmission = query({
  args: { serverSecret: v.string(), userId: v.id("users"), treeId: v.id("trees") },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const tree = await ctx.db.get(args.treeId)
    if (!tree || tree.userId !== args.userId) return null
    const evidence = await ctx.db.query("treeEvidence").withIndex("by_treeId", (q) => q.eq("treeId", args.treeId)).collect()
    return {
      treeIdBytesHex: tree.treeIdBytesHex ?? null,
      locationCommitmentHex: tree.locationCommitmentHex ?? null,
      registrationStatus: tree.registrationStatus ?? null,
      evidence: evidence.filter((e) => e.kind === "photo").map((e) => e.sha256),
    }
  },
})

/** Locks the registration and evidence and puts the tree in the Nature Hero queue. */
export const submitTree = mutation({
  args: {
    serverSecret: v.string(),
    userId: v.id("users"),
    treeId: v.id("trees"),
    evidenceHashHex: v.string(),
    replacesTreeId: v.optional(v.id("trees")),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const tree = await ctx.db.get(args.treeId)
    if (!tree || tree.userId !== args.userId) throw new ConvexError("Tree not found")
    if (tree.registrationStatus === "submitted") throw new ConvexError("This tree is already submitted")
    if (!tree.plantingDate) throw new ConvexError("This tree has no planting date. Please register it again with one.")
    const photo = await ctx.db.query("treeEvidence").withIndex("by_treeId", (q) => q.eq("treeId", args.treeId)).first()
    if (!photo) throw new ConvexError("Attach at least one evidence photo first")
    const link = await activeLinkForUser(ctx, args.userId)
    if (!link) throw new ConvexError("Link a wallet to your account first")
    if (args.replacesTreeId) {
      const original = await ctx.db.get(args.replacesTreeId)
      if (!original || original.userId !== args.userId || original._id === tree._id || !original.certificateId) {
        throw new ConvexError("You can only replace your own certified tree")
      }
      if (original.replacedByTreeId) throw new ConvexError("That tree has already been replaced")
    }
    await ctx.db.patch(args.treeId, {
      evidenceHashHex: args.evidenceHashHex,
      replacesTreeId: args.replacesTreeId,
      walletAddress: link.wallet,
      registrationStatus: "submitted",
      submittedAt: new Date().toISOString(),
      approvalsCount: 0,
      rejectionsCount: 0,
    })
    await bumpStat(ctx, "total_trees", 1)
    await bumpStat(ctx, "pending_trees", 1)
    return true
  },
})

// ─── Minting ────────────────────────────────────────────

export const certificateIdString = (n: number) => `NTR-CERT-${String(n).padStart(6, "0")}`

/** Creates or updates a clan after its Core collection exists (scripts/setup-collections.ts). */
export const upsertCategory = mutation({
  args: {
    serverSecret: v.string(),
    categoryId: v.number(),
    name: v.string(),
    symbol: v.string(),
    guardianTitle: v.string(),
    collection: v.string(),
    collectionUri: v.string(),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const { serverSecret: _s, ...row } = args
    const updatedAt = new Date().toISOString()
    const all = await ctx.db.query("clanCategories").collect()
    const existing = all.find((c) => c.categoryId === args.categoryId)
    if (existing) {
      if (existing.minted > 0 && existing.collection !== args.collection) throw new ConvexError("This clan already has badges in another collection")
      await ctx.db.patch(existing._id, { ...row, updatedAt })
      return existing._id
    }
    if (all.reduce((n, c) => n + c.maxSupply, CLAN_MAX_SUPPLY) > TOTAL_MAX_SUPPLY) throw new ConvexError("Total Clan Identity supply would exceed 4,444")
    return ctx.db.insert("clanCategories", { ...row, enabled: true, maxSupply: CLAN_MAX_SUPPLY, minted: 0, updatedAt })
  },
})

/** Whether this account may create artwork for a clan. Returns the clan's public details. */
export const checkClanEligibility = query({
  args: { serverSecret: v.string(), userId: v.id("users"), categoryId: v.number() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const c = await ctx.db.query("clanCategories").withIndex("by_categoryId", (q) => q.eq("categoryId", args.categoryId)).first()
    if (!c?.enabled) throw new ConvexError("This clan is not open")
    if (c.minted >= c.maxSupply) throw new ConvexError("This clan is fully minted")
    const held = await ctx.db.query("clanMemberships").withIndex("by_userId", (q) => q.eq("userId", args.userId)).collect()
    if (held.some((m) => m.categoryId === args.categoryId)) throw new ConvexError("You already hold this Clan Identity")
    return { name: c.name, symbol: c.symbol, guardianTitle: c.guardianTitle }
  },
})

/**
 * Applies the Clan Identity and two-Nature-Hero rules and allocates the tree's certificate number
 * once, so a retried mint always produces the same Certificate ID.
 */
export const prepareCertificate = mutation({
  args: { serverSecret: v.string(), userId: v.id("users"), treeId: v.id("trees") },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const tree = await ctx.db.get(args.treeId)
    if (!tree || tree.userId !== args.userId) throw new ConvexError("Tree not found")
    if (tree.status === "minted") throw new ConvexError("This tree already has a certificate")
    if (tree.status !== "verified") throw new ConvexError("This tree has not been verified by two Nature Heroes")
    const clans = await ctx.db.query("clanMemberships").withIndex("by_userId", (q) => q.eq("userId", args.userId)).collect()
    if (!clans.length) throw new ConvexError("Mint your Clan Identity first: a Tree Certificate needs one")
    if (clans.every((m) => m.status === "revoked")) throw new ConvexError("Your Clan Identity is revoked, so you cannot mint a Tree Certificate")
    const approvals = await countingApprovals(ctx, tree)
    if (approvals.length < REQUIRED_VOTES) {
      throw new ConvexError("An approving Nature Hero is no longer active, so another Nature Hero must review this tree before it can be certified")
    }
    const number = tree.certificateNumber ?? (await bumpStat(ctx, "certificate_numbers", 1))
    if (!tree.certificateNumber) await ctx.db.patch(tree._id, { certificateNumber: number })
    return {
      certificateNumber: number,
      certificateId: certificateIdString(number),
      treeIdHex: tree.treeIdBytesHex!,
      name: tree.name,
      species: tree.species,
      region: tree.location,
      community: tree.community ?? null,
      coarseLat: coarse(tree.lat),
      coarseLng: coarse(tree.lng),
      plantingDate: tree.plantingDate!,
      verifiedAt: tree.verifiedAt!,
      approvals: approvals.length,
      evidenceHashHex: tree.evidenceHashHex!,
      locationCommitmentHex: tree.locationCommitmentHex!,
      publicPhoto: tree.imageUrl ?? null,
    }
  },
})

/**
 * Reserves one mint before its transaction is handed to a wallet.
 *
 * Supply: minted + transactions that could still land must stay below the cap.
 * A transaction can land only until its last valid block height, so older
 * reservations stop counting once that height is final. `onChainMinted` is
 * Core's own counter, read after `finalizedHeight`, and covers mints that
 * landed but are not recorded here yet.
 */
export const reserveMint = mutation({
  args: {
    serverSecret: v.string(),
    kind: v.union(v.literal("clan"), v.literal("certificate")),
    userId: v.id("users"),
    refId: v.string(),
    wallet: v.string(),
    asset: v.string(),
    metadataUri: v.string(),
    feeLamports: v.number(),
    solUsd: v.number(),
    treasury: v.string(),
    lastValidBlockHeight: v.number(),
    finalizedHeight: v.number(),
    onChainMinted: v.number(),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    await rateLimit(ctx, `mint:${args.userId}`, 20, 60 * 60 * 1000)
    let categoryId: number | undefined
    if (args.kind === "clan") {
      const job = await ctx.db.get(args.refId as Id<"generationJobs">)
      if (!job || job.userId !== args.userId) throw new ConvexError("Artwork not found")
      if (job.status !== "ready" || job.metadataUri !== args.metadataUri) throw new ConvexError("This artwork is not ready to mint")
      categoryId = job.categoryId
      const category = await ctx.db.query("clanCategories").withIndex("by_categoryId", (q) => q.eq("categoryId", job.categoryId)).first()
      if (!category?.enabled) throw new ConvexError("This clan is not open")
      const open = [
        ...(await ctx.db.query("mintRecords").withIndex("by_status", (q) => q.eq("status", "built")).collect()),
        ...(await ctx.db.query("mintRecords").withIndex("by_status", (q) => q.eq("status", "submitted")).collect()),
      ]
      const pending = new Set(
        open
          .filter((r) => r.categoryId === categoryId && r.asset !== args.asset && r.lastValidBlockHeight >= args.finalizedHeight)
          .map((r) => r.asset),
      )
      if (Math.max(category.minted, args.onChainMinted) + pending.size >= category.maxSupply) throw new ConvexError("This clan is fully minted")
    }
    const now = new Date().toISOString()
    const { serverSecret: _s, finalizedHeight: _f, onChainMinted: _o, ...row } = args
    return ctx.db.insert("mintRecords", { ...row, categoryId, status: "built", createdAt: now, updatedAt: now })
  },
})

export const getMintRecord = query({
  args: { serverSecret: v.string(), mintRecordId: v.id("mintRecords") },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    return ctx.db.get(args.mintRecordId)
  },
})

/** Mint transactions whose outcome is not known yet. */
export const listOpenMints = query({
  args: { serverSecret: v.string() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    return [
      ...(await ctx.db.query("mintRecords").withIndex("by_status", (q) => q.eq("status", "built")).collect()),
      ...(await ctx.db.query("mintRecords").withIndex("by_status", (q) => q.eq("status", "submitted")).collect()),
    ]
  },
})

export const updateMintRecord = mutation({
  args: {
    serverSecret: v.string(),
    mintRecordId: v.id("mintRecords"),
    status: v.union(v.literal("submitted"), v.literal("expired")),
    txSignature: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const rec = await ctx.db.get(args.mintRecordId)
    if (!rec || rec.status === "confirmed" || rec.status === "expired") return
    await ctx.db.patch(rec._id, { status: args.status, txSignature: args.txSignature ?? rec.txSignature, updatedAt: new Date().toISOString() })
  },
})

/**
 * Records a mint the server has read back from the chain at finalized
 * commitment. Safe to repeat: one asset is recorded once.
 */
export const recordMint = mutation({
  args: {
    serverSecret: v.string(),
    asset: v.string(),
    owner: v.string(),
    metadataUri: v.string(),
    wallet: v.string(),
    treasury: v.string(),
    feeLamports: v.number(),
    txSignature: v.string(),
    slot: v.number(),
  },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const records = await ctx.db.query("mintRecords").withIndex("by_asset", (q) => q.eq("asset", args.asset)).collect()
    if (records.some((r) => r.status === "confirmed")) return "already_recorded"
    const rec = records.find(
      (r) => r.metadataUri === args.metadataUri && r.wallet === args.wallet && r.treasury === args.treasury && r.feeLamports === args.feeLamports,
    )
    if (!rec) throw new ConvexError(`No mint record matches the payment made for asset ${args.asset}`)
    const now = new Date().toISOString()
    for (const r of records) {
      await ctx.db.patch(r._id, r._id === rec._id ? { status: "confirmed", txSignature: args.txSignature, updatedAt: now } : { status: "expired", updatedAt: now })
    }

    if (rec.kind === "clan") {
      const category = (await ctx.db.query("clanCategories").withIndex("by_categoryId", (q) => q.eq("categoryId", rec.categoryId!)).first())!
      const serial = category.minted + 1
      await ctx.db.patch(category._id, { minted: serial, updatedAt: now })
      await ctx.db.insert("clanMemberships", {
        asset: args.asset, userId: rec.userId, categoryId: category.categoryId, serial, wallet: rec.wallet, metadataUri: args.metadataUri,
        status: "active", chainStatus: "active", feeLamports: args.feeLamports, mintTx: args.txSignature, mintedAt: now, updatedAt: now,
      })
      await ctx.db.patch(rec.refId as Id<"generationJobs">, { status: "minted", asset: args.asset, mintTx: args.txSignature, updatedAt: now })
    } else {
      const tree = (await ctx.db.get(rec.refId as Id<"trees">))!
      const certificateId = certificateIdString(tree.certificateNumber!)
      await ctx.db.insert("certificates", {
        asset: args.asset, treeId: tree._id, userId: rec.userId, certificateNumber: tree.certificateNumber!, certificateId,
        treeIdHex: tree.treeIdBytesHex!, initialHolder: rec.wallet, currentHolder: args.owner, holderCheckedSlot: args.slot,
        metadataUri: args.metadataUri, approvers: (await countingApprovals(ctx, tree)).map((a) => a.validatorWallet),
        status: "active", chainStatus: "active", feeLamports: args.feeLamports, mintTx: args.txSignature, issuedAt: now, updatedAt: now,
      })
      await ctx.db.patch(tree._id, { status: "minted", certificateId, certificateStatus: "active", nftAssetAddress: args.asset, mintTx: args.txSignature })
      await bumpStat(ctx, "minted_trees", 1)
    }
    await audit(ctx, {
      actorUserId: rec.userId, actor: rec.wallet, action: `${rec.kind}.minted`, targetType: "asset", targetId: args.asset,
      details: { feeLamports: args.feeLamports }, txSignature: args.txSignature,
    })
    return "recorded"
  },
})

// ─── Keeping chain and database in step (reconciler) ────

/** NFTs whose status has not been written to their Core asset yet. */
export const listStatusSync = query({
  args: { serverSecret: v.string() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const clan = await ctx.db.query("clanMemberships").filter((q) => q.neq(q.field("status"), q.field("chainStatus"))).collect()
    const certs = await ctx.db.query("certificates").filter((q) => q.neq(q.field("status"), q.field("chainStatus"))).collect()
    return [
      ...clan.map((m) => ({ kind: "clan" as const, categoryId: m.categoryId, asset: m.asset, status: m.status })),
      ...certs.map((c) => ({ kind: "certificate" as const, categoryId: null, asset: c.asset, status: c.status })),
    ]
  },
})

export const markStatusSynced = mutation({
  args: { serverSecret: v.string(), asset: v.string(), status: v.string(), txSignature: v.union(v.string(), v.null()) },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const row =
      (await ctx.db.query("clanMemberships").withIndex("by_asset", (q) => q.eq("asset", args.asset)).first()) ??
      (await ctx.db.query("certificates").withIndex("by_asset", (q) => q.eq("asset", args.asset)).first())
    if (!row) throw new ConvexError("Asset not found")
    await ctx.db.patch(row._id, { chainStatus: args.status })
    const last = await ctx.db.query("nftStatusHistory").withIndex("by_asset_seq", (q) => q.eq("asset", args.asset)).order("desc").first()
    if (last && last.to === args.status && args.txSignature) await ctx.db.patch(last._id, { txSignature: args.txSignature })
  },
})

export const listCertificateAssets = query({
  args: { serverSecret: v.string() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    return (await ctx.db.query("certificates").collect()).map((c) => ({ asset: c.asset, holder: c.currentHolder }))
  },
})

export const setCertificateHolder = mutation({
  args: { serverSecret: v.string(), asset: v.string(), holder: v.string(), slot: v.number() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const c = await ctx.db.query("certificates").withIndex("by_asset", (q) => q.eq("asset", args.asset)).first()
    if (c && args.slot >= c.holderCheckedSlot) await ctx.db.patch(c._id, { currentHolder: args.holder, holderCheckedSlot: args.slot })
  },
})

// ─── Artwork generation jobs ────────────────────────────

export const createGenerationJob = mutation({
  args: {
    serverSecret: v.string(),
    userId: v.id("users"),
    categoryId: v.number(),
    character: v.string(),
    generator: v.string(),
    templateSources: v.array(v.string()),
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
    // A job left "in progress" by a server crash stops blocking after 10 minutes.
    const stalled = (j: (typeof mine)[number]) => ["generating", "uploading"].includes(j.status) && Date.now() - Date.parse(j.updatedAt) > 10 * 60 * 1000
    const active = mine.filter((j) => !["failed", "rejected", "minted"].includes(j.status) && !stalled(j))
    if (active.length >= args.maxActivePerUser) {
      throw new ConvexError("You already have an artwork in progress. Finish or discard it first.")
    }
    const now = new Date().toISOString()
    const { serverSecret: _s, maxActivePerUser: _m, maxPerDay: _d, ...rest } = args
    return ctx.db.insert("generationJobs", {
      ...rest,
      status: "generating",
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
    traits: v.optional(v.string()),
    imageCid: v.optional(v.string()),
    metadataUri: v.optional(v.string()),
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
    const known = await ctx.db.query("ipfsUploads").withIndex("by_cid", (q) => q.eq("cid", args.cid)).first()
    if (known) return known._id
    return ctx.db.insert("ipfsUploads", { ...row, createdAt: new Date().toISOString() })
  },
})

/** Stored files not read back in the last day, longest unchecked first. */
export const listUploadsToCheck = query({
  args: { serverSecret: v.string(), limit: v.number() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    const rows = await ctx.db.query("ipfsUploads").withIndex("by_checkedAt").take(args.limit)
    return rows.filter((r) => !r.checkedAt || r.checkedAt < Date.now() - 24 * 60 * 60 * 1000).map(({ _id, cid, sha256 }) => ({ _id, cid, sha256 }))
  },
})

export const markUploadChecked = mutation({
  args: { serverSecret: v.string(), id: v.id("ipfsUploads"), ok: v.boolean() },
  handler: async (ctx, args) => {
    assertServerSecret(args.serverSecret)
    await ctx.db.patch(args.id, { pinStatus: args.ok ? "verified" : "missing", checkedAt: Date.now() })
  },
})
