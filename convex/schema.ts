import { defineSchema, defineTable } from "convex/server"
import { v } from "convex/values"

export const userRoles = v.union(
  v.literal("user"),
  v.literal("nature_hero_pending"),
  v.literal("nature_hero"),
  v.literal("admin"),
  v.literal("super_admin"),
)

export const treeStatuses = v.union(
  v.literal("pending"),
  v.literal("verified"),
  v.literal("minted"),
  v.literal("rejected"),
)

export const applicationStatuses = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("rejected"),
)

export const messageStatuses = v.union(
  v.literal("unread"),
  v.literal("read"),
  v.literal("resolved"),
)

export default defineSchema({
  users: defineTable({
    email: v.optional(v.string()),
    passwordHash: v.optional(v.string()),
    name: v.optional(v.string()),
    walletAddress: v.optional(v.string()),
    displayName: v.optional(v.string()),
    bio: v.optional(v.string()),
    avatar: v.optional(v.string()),
    country: v.optional(v.string()),
    region: v.optional(v.string()),
    isActive: v.optional(v.boolean()),
    role: userRoles,
    joinedAt: v.string(),
    /** Extra capability grants on top of the role defaults (convex/lib/auth.ts). */
    capabilities: v.optional(v.array(v.string())),
    authProvider: v.optional(v.string()),
    deactivatedAt: v.optional(v.string()),
  })
    .index("by_email", ["email"])
    .index("by_walletAddress", ["walletAddress"]),

  trees: defineTable({
    walletAddress: v.string(),
    name: v.string(),
    species: v.string(),
    location: v.string(),
    lat: v.number(),
    lng: v.number(),
    imageUrl: v.optional(v.string()),
    status: treeStatuses,
    createdAt: v.string(),
    userId: v.optional(v.id("users")),
    plantingDate: v.optional(v.string()),
    community: v.optional(v.string()),
    // Identity and evidence. The Tree ID is derived from treeUuid, never from a wallet.
    treeUuid: v.optional(v.string()),
    treeIdBytesHex: v.optional(v.string()),
    evidenceHashHex: v.optional(v.string()),
    locationCommitmentHex: v.optional(v.string()),
    /** Private salt for the location commitment. Never returned publicly. */
    locationSalt: v.optional(v.string()),
    // Verification by Nature Heroes
    registrationStatus: v.optional(v.string()), // draft | submitted
    submittedAt: v.optional(v.string()),
    approvalsCount: v.optional(v.number()),
    rejectionsCount: v.optional(v.number()),
    verifiedAt: v.optional(v.string()),
    replacesTreeId: v.optional(v.id("trees")),
    replacedByTreeId: v.optional(v.id("trees")),
    // Certificate. The number is allocated once, at the first mint attempt.
    certificateNumber: v.optional(v.number()),
    certificateId: v.optional(v.string()),
    certificateStatus: v.optional(v.string()),
    nftAssetAddress: v.optional(v.string()),
    mintTx: v.optional(v.string()),
  })
    .index("by_walletAddress", ["walletAddress"])
    .index("by_userId", ["userId"])
    .index("by_status", ["status"]),

  natureHeroApplications: defineTable({
    userId: v.id("users"),
    walletAddress: v.string(),
    fullName: v.string(),
    email: v.string(),
    cityRegion: v.string(),
    country: v.string(),
    motivation: v.string(),
    experience: v.optional(v.string()),
    status: applicationStatuses,
    reviewedBy: v.optional(v.string()),
    reason: v.optional(v.string()),
    submittedAt: v.string(),
  })
    .index("by_status", ["status"])
    .index("by_userId", ["userId"]),

  campaigns: defineTable({
    name: v.string(),
    region: v.string(),
    participantLimit: v.number(),
    description: v.string(),
    imageUrl: v.optional(v.string()),
    createdBy: v.string(),
    createdByWallet: v.string(),
    joined: v.number(),
    createdAt: v.string(),
  }).index("by_createdAt", ["createdAt"]),

  campaignMembers: defineTable({
    campaignId: v.id("campaigns"),
    userId: v.id("users"),
    joinedAt: v.string(),
  })
    .index("by_campaign_user", ["campaignId", "userId"])
    .index("by_userId", ["userId"]),

  sessions: defineTable({
    userId: v.id("users"),
    /** Legacy plaintext token (pre-hardening). Never accepted for authentication. */
    token: v.optional(v.string()),
    /** sha256(session token) hex. The raw token is only ever held by the client. */
    tokenHash: v.optional(v.string()),
    expiresAt: v.string(),
    createdAt: v.optional(v.string()),
    lastSeenAt: v.optional(v.string()),
    revokedAt: v.optional(v.string()),
    provider: v.optional(v.string()),
  })
    .index("by_token", ["token"])
    .index("by_tokenHash", ["tokenHash"])
    .index("by_userId", ["userId"]),

  validations: defineTable({
    treeId: v.id("trees"),
    validatorId: v.id("users"),
    validatorWallet: v.string(),
    approved: v.boolean(),
    decision: v.optional(v.string()),
    status: v.optional(v.string()),
    notes: v.optional(v.string()),
    createdAt: v.string(),
    /** The message the Nature Hero signed with their linked wallet, and the signature. */
    signedMessage: v.optional(v.string()),
    signature: v.optional(v.string()),
  })
    .index("by_treeId", ["treeId"])
    .index("by_validatorId", ["validatorId"])
    .index("by_treeId_validatorId", ["treeId", "validatorId"]),

  stats: defineTable({
    key: v.string(),
    value: v.number(),
    updatedAt: v.optional(v.string()),
  }).index("by_key", ["key"]),

  adminActions: defineTable({
    adminId: v.id("users"),
    action: v.string(),
    targetType: v.optional(v.string()),
    targetId: v.optional(v.string()),
    details: v.optional(v.string()),
    createdAt: v.string(),
  }).index("by_adminId", ["adminId"]),

  contactMessages: defineTable({
    name: v.string(),
    email: v.string(),
    message: v.string(),
    status: messageStatuses,
    createdAt: v.string(),
  })
    .index("by_status", ["status"])
    .index("by_createdAt", ["createdAt"]),

  // ─── Security ───────────────────────────────────────────
  rateLimits: defineTable({
    key: v.string(),
    windowStart: v.number(),
    count: v.number(),
  }).index("by_key", ["key"]),

  walletChallenges: defineTable({
    /** Set for "link" challenges; absent for wallet sign-in challenges. */
    userId: v.optional(v.id("users")),
    purpose: v.union(v.literal("login"), v.literal("link"), v.literal("review")),
    review: v.optional(v.object({ treeId: v.id("trees"), approve: v.boolean(), notes: v.string() })),
    wallet: v.string(),
    nonce: v.string(),
    message: v.string(),
    expiresAt: v.number(),
    usedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_nonce", ["nonce"])
    .index("by_userId", ["userId"]),

  walletLinks: defineTable({
    userId: v.id("users"),
    wallet: v.string(),
    status: v.union(v.literal("active"), v.literal("unlinked")),
    verifiedAt: v.string(),
    unlinkedAt: v.optional(v.string()),
    challengeNonce: v.string(),
  })
    .index("by_wallet", ["wallet"])
    .index("by_userId", ["userId"]),

  auditLogs: defineTable({
    actorUserId: v.optional(v.id("users")),
    actor: v.string(),
    action: v.string(),
    targetType: v.optional(v.string()),
    targetId: v.optional(v.string()),
    details: v.optional(v.string()),
    txSignature: v.optional(v.string()),
    createdAt: v.string(),
  })
    .index("by_action", ["action"])
    .index("by_createdAt", ["createdAt"]),

  // ─── Private tree evidence (never returned by public queries) ───
  treeEvidence: defineTable({
    treeId: v.id("trees"),
    userId: v.id("users"),
    kind: v.string(), // photo | field_verification
    storageId: v.id("_storage"),
    sha256: v.string(),
    contentType: v.string(),
    size: v.number(),
    preciseLat: v.optional(v.number()),
    preciseLng: v.optional(v.number()),
    locationSalt: v.optional(v.string()),
    createdAt: v.string(),
  })
    .index("by_treeId", ["treeId"])
    .index("by_sha256", ["sha256"]),

  // ─── NFTs (Metaplex Core assets) ───
  clanCategories: defineTable({
    categoryId: v.number(),
    name: v.string(),
    symbol: v.string(),
    guardianTitle: v.string(),
    enabled: v.boolean(),
    maxSupply: v.number(),
    minted: v.number(),
    collection: v.string(),
    collectionUri: v.string(),
    updatedAt: v.string(),
  }).index("by_categoryId", ["categoryId"]),

  clanMemberships: defineTable({
    asset: v.string(),
    userId: v.id("users"),
    categoryId: v.number(),
    serial: v.number(),
    wallet: v.string(),
    metadataUri: v.string(),
    status: v.string(), // active | revoked | restored
    /** Last status confirmed written to the Core asset. */
    chainStatus: v.string(),
    feeLamports: v.number(),
    mintTx: v.string(),
    mintedAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_userId", ["userId"])
    .index("by_asset", ["asset"]),

  certificates: defineTable({
    asset: v.string(),
    treeId: v.id("trees"),
    userId: v.id("users"),
    certificateNumber: v.number(),
    certificateId: v.string(),
    treeIdHex: v.string(),
    initialHolder: v.string(),
    /** Read from chain; empty once the holder burned the asset. */
    currentHolder: v.string(),
    holderCheckedSlot: v.number(),
    metadataUri: v.string(),
    approvers: v.array(v.string()),
    status: v.string(), // active | at_risk | deceased | replaced | revoked
    statusBeforeRevocation: v.optional(v.string()),
    chainStatus: v.string(),
    feeLamports: v.number(),
    mintTx: v.string(),
    issuedAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_asset", ["asset"])
    .index("by_certificateNumber", ["certificateNumber"])
    .index("by_treeId", ["treeId"])
    .index("by_userId", ["userId"])
    .index("by_currentHolder", ["currentHolder"]),

  /** Append-only moderation and lifecycle history for both NFT kinds. */
  nftStatusHistory: defineTable({
    asset: v.string(),
    seq: v.number(),
    from: v.string(),
    to: v.string(),
    reasonCode: v.number(),
    caseRef: v.string(),
    actorUserId: v.id("users"),
    replacementTreeId: v.optional(v.id("trees")),
    txSignature: v.optional(v.string()),
    timestamp: v.string(),
  }).index("by_asset_seq", ["asset", "seq"]),

  /** One row per mint transaction handed to a wallet. Also the supply reservation. */
  mintRecords: defineTable({
    kind: v.union(v.literal("clan"), v.literal("certificate")),
    userId: v.id("users"),
    refId: v.string(), // generation job or tree
    categoryId: v.optional(v.number()),
    wallet: v.string(),
    asset: v.string(),
    metadataUri: v.string(),
    feeLamports: v.number(),
    solUsd: v.number(), // price the fee was quoted at
    treasury: v.string(),
    status: v.string(), // built | submitted | confirmed | expired
    lastValidBlockHeight: v.number(),
    txSignature: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_status", ["status"])
    .index("by_asset", ["asset"]),

  /** At most one row per NFT: the current or completed refund of its mint fee. */
  refunds: defineTable({
    asset: v.string(),
    mintRecordId: v.id("mintRecords"),
    to: v.string(),
    treasury: v.string(),
    lamports: v.number(),
    status: v.union(v.literal("open"), v.literal("paid")),
    signature: v.string(),
    lastValidBlockHeight: v.number(),
    reasonCode: v.number(),
    caseRef: v.string(),
    requestedBy: v.id("users"),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_status", ["status"])
    .index("by_asset", ["asset"]),

  generationJobs: defineTable({
    userId: v.id("users"),
    categoryId: v.number(),
    character: v.string(),
    status: v.string(), // generating | uploading | awaiting_review | ready | minted | failed | rejected
    attempt: v.number(),
    generator: v.string(),
    templateSources: v.array(v.string()),
    traits: v.optional(v.string()), // JSON
    imageSha256: v.optional(v.string()),
    imageCid: v.optional(v.string()),
    metadataUri: v.optional(v.string()),
    error: v.optional(v.string()),
    reviewedBy: v.optional(v.id("users")),
    asset: v.optional(v.string()),
    mintTx: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_userId", ["userId"])
    .index("by_status", ["status"])
    .index("by_imageSha256", ["imageSha256"]),

  ipfsUploads: defineTable({
    cid: v.string(),
    kind: v.string(), // image | metadata | evidence_manifest | tree_metadata
    sha256: v.string(),
    size: v.number(),
    provider: v.string(),
    pinStatus: v.string(), // pinned | verified | missing
    /** When the stored file was last read back and compared with its hash. */
    checkedAt: v.optional(v.number()),
    refType: v.optional(v.string()),
    refId: v.optional(v.string()),
    createdAt: v.string(),
  })
    .index("by_cid", ["cid"])
    .index("by_checkedAt", ["checkedAt"])
    .index("by_sha256", ["sha256"]),
})
