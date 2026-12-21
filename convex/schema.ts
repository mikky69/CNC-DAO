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
    // Blockchain validator synchronization fields
    validatorPda: v.optional(v.string()),
    isValidatorActive: v.optional(v.boolean()),
    validatorApprovedAt: v.optional(v.string()),
    badgeAsset: v.optional(v.string()),
    /** Extra capability grants on top of the role defaults (convex/lib/auth.ts). */
    capabilities: v.optional(v.array(v.string())),
    /** HMAC identity hash used on-chain (hex). Set by the trusted server. */
    accountHash: v.optional(v.string()),
    authProvider: v.optional(v.string()),
    deactivatedAt: v.optional(v.string()),
  })
    .index("by_email", ["email"])
    .index("by_accountHash", ["accountHash"])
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
    // On-chain Solana tracking fields
    onChainStatus: v.optional(v.string()),
    treeIdBytesHex: v.optional(v.string()),
    onChainPda: v.optional(v.string()),
    submissionTx: v.optional(v.string()),
    submissionSlot: v.optional(v.number()),
    approvalsCount: v.optional(v.number()),
    rejectionsCount: v.optional(v.number()),
    verifiedAt: v.optional(v.string()),
    nftAssetAddress: v.optional(v.string()),
    mintTx: v.optional(v.string()),
    mintSlot: v.optional(v.number()),
    lastSyncedSlot: v.optional(v.number()),
    lastSyncedAt: v.optional(v.string()),
    // Certificate programme fields
    userId: v.optional(v.id("users")),
    treeUuid: v.optional(v.string()),
    plantingDate: v.optional(v.string()),
    community: v.optional(v.string()),
    evidenceHashHex: v.optional(v.string()),
    locationCommitmentHex: v.optional(v.string()),
    /** Private salt for the on-chain location commitment. Never returned publicly. */
    locationSalt: v.optional(v.string()),
    publicMetadataCid: v.optional(v.string()),
    registrationStatus: v.optional(v.string()), // draft | tx_pending | registered | failed
    certificatePda: v.optional(v.string()),
    certificateId: v.optional(v.string()),
    certificateStatus: v.optional(v.string()),
    replacesTreePda: v.optional(v.string()),
    replacedByTreePda: v.optional(v.string()),
  })
    .index("by_walletAddress", ["walletAddress"])
    .index("by_userId", ["userId"])
    .index("by_treeUuid", ["treeUuid"])
    .index("by_status", ["status"])
    .index("by_onChainPda", ["onChainPda"])
    .index("by_treeIdBytesHex", ["treeIdBytesHex"]),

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
    // On-chain Solana tracking fields
    txSignature: v.optional(v.string()),
    slot: v.optional(v.number()),
    onChainPda: v.optional(v.string()),
  })
    .index("by_treeId", ["treeId"])
    .index("by_validatorId", ["validatorId"])
    .index("by_treeId_validatorId", ["treeId", "validatorId"])
    .index("by_txSignature", ["txSignature"]),

  stats: defineTable({
    key: v.string(),
    value: v.number(),
    updatedAt: v.optional(v.string()),
  }).index("by_key", ["key"]),

  milestoneClaims: defineTable({
    walletAddress: v.string(),
    tier: v.number(), // 0 = First Root, 1 = Grove Builder, 2 = Forest Guardian
    badgeName: v.string(),
    badgeAsset: v.string(),
    treesVerified: v.number(),
    txSignature: v.string(),
    slot: v.number(),
    claimedAt: v.string(),
  })
    .index("by_walletAddress", ["walletAddress"])
    .index("by_badgeAsset", ["badgeAsset"])
    .index("by_wallet_tier", ["walletAddress", "tier"])
    .index("by_txSignature", ["txSignature"]),

  protocolConfigs: defineTable({
    adminAuthority: v.string(),
    feeTreasury: v.string(),
    requiredApprovals: v.number(),
    isPaused: v.boolean(),
    protocolFeeLamports: v.string(),
    treeCollection: v.optional(v.string()),
    badgeCollection: v.optional(v.string()),
    lastSyncedSlot: v.number(),
    updatedAt: v.string(),
  }).index("by_adminAuthority", ["adminAuthority"]),

  indexerState: defineTable({
    key: v.string(),
    lastSlot: v.number(),
    lastSignature: v.optional(v.string()),
    processedEventsCount: v.number(),
    updatedAt: v.string(),
  }).index("by_key", ["key"]),

  indexerErrors: defineTable({
    signature: v.string(),
    slot: v.optional(v.number()),
    eventName: v.string(),
    errorMessage: v.string(),
    rawEvent: v.string(),
    resolved: v.boolean(),
    timestamp: v.string(),
  })
    .index("by_signature", ["signature"])
    .index("by_resolved", ["resolved"]),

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
    purpose: v.union(v.literal("login"), v.literal("link")),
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

  // ─── Clan Identity NFT (cache of on-chain state + workflow) ───
  clanCategories: defineTable({
    categoryId: v.number(),
    name: v.string(),
    symbol: v.string(),
    guardianTitle: v.string(),
    enabled: v.boolean(),
    maxSupply: v.number(),
    minted: v.number(),
    collectionUri: v.string(),
    pda: v.optional(v.string()),
    lastSyncedSlot: v.optional(v.number()),
    updatedAt: v.string(),
  }).index("by_categoryId", ["categoryId"]),

  clanMemberships: defineTable({
    membershipPda: v.string(),
    accountHash: v.string(),
    userId: v.optional(v.id("users")),
    categoryId: v.number(),
    serial: v.number(),
    wallet: v.string(),
    mint: v.string(),
    tokenAccount: v.optional(v.string()),
    metadataUri: v.string(),
    status: v.string(), // active | revoked | restored
    feePaidLamports: v.optional(v.string()),
    mintTx: v.optional(v.string()),
    mintSlot: v.optional(v.number()),
    lastStatusReason: v.optional(v.number()),
    lastSyncedSlot: v.optional(v.number()),
    updatedAt: v.string(),
  })
    .index("by_membershipPda", ["membershipPda"])
    .index("by_accountHash", ["accountHash"])
    .index("by_userId", ["userId"])
    .index("by_mint", ["mint"]),

  membershipStatusHistory: defineTable({
    membershipPda: v.string(),
    seq: v.number(),
    from: v.string(),
    to: v.string(),
    reasonCode: v.number(),
    actor: v.string(),
    txSignature: v.string(),
    slot: v.number(),
    timestamp: v.string(),
  }).index("by_membership_seq", ["membershipPda", "seq"]),

  generationJobs: defineTable({
    userId: v.id("users"),
    categoryId: v.number(),
    character: v.string(),
    status: v.string(), // queued | generating | validating | uploading | awaiting_review | ready | mint_pending | minted | failed | rejected
    attempt: v.number(),
    provider: v.optional(v.string()),
    model: v.optional(v.string()),
    templateSources: v.optional(v.array(v.string())),
    traits: v.optional(v.string()), // JSON
    prompt: v.optional(v.string()),
    imageSha256: v.optional(v.string()),
    imageStorageId: v.optional(v.id("_storage")),
    imageCid: v.optional(v.string()),
    metadataCid: v.optional(v.string()),
    metadataUri: v.optional(v.string()),
    costEstimateUsd: v.optional(v.number()),
    error: v.optional(v.string()),
    reviewedBy: v.optional(v.id("users")),
    mintTx: v.optional(v.string()),
    membershipPda: v.optional(v.string()),
    mintAddress: v.optional(v.string()),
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
    pinStatus: v.string(), // pinned | unverified | failed
    refType: v.optional(v.string()),
    refId: v.optional(v.string()),
    createdAt: v.string(),
  })
    .index("by_cid", ["cid"])
    .index("by_sha256", ["sha256"]),

  mintRecords: defineTable({
    kind: v.string(), // clan | certificate | tree_registration
    userId: v.id("users"),
    refId: v.string(),
    wallet: v.string(),
    expectedAccount: v.string(), // membership/certificate/tree PDA
    assetAddress: v.optional(v.string()),
    status: v.string(), // built | submitted | confirmed | expired | failed
    txSignature: v.optional(v.string()),
    lastValidBlockHeight: v.optional(v.number()),
    reservedNumber: v.optional(v.number()),
    error: v.optional(v.string()),
    createdAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_ref", ["kind", "refId"])
    .index("by_status", ["status"])
    .index("by_expectedAccount", ["expectedAccount"]),

  // ─── Tree Certificate NFT (cache of on-chain state) ───
  certificates: defineTable({
    certificatePda: v.string(),
    certificateNumber: v.number(),
    certificateId: v.string(),
    treePda: v.string(),
    treeIdHex: v.string(),
    asset: v.string(),
    initialHolder: v.string(),
    currentHolder: v.optional(v.string()),
    holderCheckedSlot: v.optional(v.number()),
    accountHash: v.string(),
    metadataUri: v.string(),
    status: v.string(),
    approvers: v.array(v.string()),
    mintTx: v.optional(v.string()),
    issuedAt: v.string(),
    updatedAt: v.string(),
  })
    .index("by_certificatePda", ["certificatePda"])
    .index("by_treePda", ["treePda"])
    .index("by_asset", ["asset"])
    .index("by_currentHolder", ["currentHolder"]),

  certificateStatusHistory: defineTable({
    certificatePda: v.string(),
    seq: v.number(),
    from: v.string(),
    to: v.string(),
    reasonCode: v.number(),
    actor: v.string(),
    replacementTree: v.optional(v.string()),
    txSignature: v.string(),
    slot: v.number(),
    timestamp: v.string(),
  }).index("by_certificate_seq", ["certificatePda", "seq"]),

  ownershipSnapshots: defineTable({
    asset: v.string(),
    owner: v.string(),
    slot: v.number(),
    observedAt: v.string(),
  }).index("by_asset", ["asset"]),

  // ─── Indexer bookkeeping ───
  indexedEvents: defineTable({
    key: v.string(), // `${signature}:${eventIndex}`
    program: v.string(),
    name: v.string(),
    signature: v.string(),
    slot: v.number(),
    processedAt: v.string(),
  })
    .index("by_key", ["key"])
    .index("by_signature", ["signature"]),

  /** Latest known on-chain config per programme (cache; chain is authoritative). */
  programConfigs: defineTable({
    program: v.string(), // naturre | naturre_clan
    isPaused: v.optional(v.boolean()),
    data: v.string(), // JSON of merged config fields
    lastSyncedSlot: v.number(),
    updatedAt: v.string(),
  }).index("by_program", ["program"]),

  onChainValidators: defineTable({
    wallet: v.string(),
    accountHash: v.string(),
    userId: v.optional(v.id("users")),
    isActive: v.boolean(),
    badgeAsset: v.optional(v.string()),
    approvedAt: v.string(),
    revokedAt: v.optional(v.string()),
    lastSyncedSlot: v.number(),
  })
    .index("by_wallet", ["wallet"])
    .index("by_userId", ["userId"]),
})
