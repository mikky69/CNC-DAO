/**
 * Indexer → Convex synchronisation.
 *
 * Every mutation here requires INDEXER_SYNC_SECRET and FAILS CLOSED when the
 * secret is not configured. Rows written here are a cache of on-chain state:
 * the Solana programmes remain the authority for ownership, supply,
 * verification consensus and mint history. The reconciler can always rebuild
 * these rows from chain.
 *
 * Event payload convention (produced by server/indexer/normalize.ts):
 *  - keys camelCase; pubkeys base58; [u8; N] arrays lowercase hex;
 *  - u64/i64 as decimal strings; u8/u16/u32 as numbers;
 *  - enums as snake_case strings ("at_risk"); Option::None as null.
 */
import { v, ConvexError } from "convex/values"
import { mutation, query } from "./_generated/server"
import type { MutationCtx } from "./_generated/server"
import type { Doc } from "./_generated/dataModel"
import { assertIndexerSecret } from "./lib/auth"

type Data = Record<string, any>
type EventCtx = { program: string; name: string; signature: string; slot: number; blockTime: number; data: Data }

const MILESTONE_NAMES = ["First Root", "Grove Builder", "Forest Guardian"]

function iso(ts: unknown, fallbackSecs: number) {
  const n = Number(ts ?? fallbackSecs)
  return new Date((Number.isFinite(n) && n > 0 ? n : fallbackSecs) * 1000).toISOString()
}

function str(x: unknown): string {
  if (typeof x !== "string" || !x) throw new ConvexError("Malformed event payload")
  return x
}

function certificateIdString(n: number) {
  return `NTR-CERT-${String(n).padStart(6, "0")}`
}

async function bumpStat(ctx: MutationCtx, key: string, delta: number) {
  const row = await ctx.db
    .query("stats")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first()
  const now = new Date().toISOString()
  if (row) await ctx.db.patch(row._id, { value: Math.max(0, row.value + delta), updatedAt: now })
  else await ctx.db.insert("stats", { key, value: Math.max(0, delta), updatedAt: now })
}

async function mergeProgramConfig(ctx: MutationCtx, e: EventCtx, fields: Data) {
  const row = await ctx.db
    .query("programConfigs")
    .withIndex("by_program", (q) => q.eq("program", e.program))
    .first()
  const now = new Date().toISOString()
  if (row && row.lastSyncedSlot > e.slot) return // older than what we hold
  const merged = { ...(row ? JSON.parse(row.data) : {}), ...fields }
  const isPaused = typeof fields.isPaused === "boolean" ? fields.isPaused : row?.isPaused
  if (row) await ctx.db.patch(row._id, { data: JSON.stringify(merged), isPaused, lastSyncedSlot: e.slot, updatedAt: now })
  else await ctx.db.insert("programConfigs", { program: e.program, data: JSON.stringify(merged), isPaused, lastSyncedSlot: e.slot, updatedAt: now })
}

async function confirmMintRecord(ctx: MutationCtx, expectedAccount: string, signature: string, assetAddress?: string) {
  const records = await ctx.db
    .query("mintRecords")
    .withIndex("by_expectedAccount", (q) => q.eq("expectedAccount", expectedAccount))
    .collect()
  const now = new Date().toISOString()
  for (const r of records) {
    if (r.status === "confirmed") continue
    await ctx.db.patch(r._id, { status: "confirmed", txSignature: signature, assetAddress, updatedAt: now })
  }
}

async function treeByPda(ctx: MutationCtx, pda: string) {
  return ctx.db
    .query("trees")
    .withIndex("by_onChainPda", (q) => q.eq("onChainPda", pda))
    .first()
}

async function userByAccountHash(ctx: MutationCtx, accountHash: string) {
  return ctx.db
    .query("users")
    .withIndex("by_accountHash", (q) => q.eq("accountHash", accountHash))
    .first()
}

// ─── naturre (certificate programme) ────────────────────

async function applyNaturre(ctx: MutationCtx, e: EventCtx): Promise<"applied" | "ignored"> {
  const d = e.data
  const at = iso(d.timestamp, e.blockTime)
  switch (e.name) {
    case "ProtocolInitialized":
      await mergeProgramConfig(ctx, e, {
        superAdmin: d.superAdmin,
        attestor: d.attestor,
        requiredApprovals: d.requiredApprovals,
        requireClanMembership: d.requireClanMembership,
        isPaused: false,
        initializedAt: at,
      })
      return "applied"
    case "ConfigUpdated":
      await mergeProgramConfig(ctx, e, {
        requiredApprovals: d.requiredApprovals,
        requireClanMembership: d.requireClanMembership,
        certificateFeeMode: d.certificateFeeMode,
      })
      return "applied"
    case "ProtocolPauseToggled":
      await mergeProgramConfig(ctx, e, { isPaused: Boolean(d.isPaused) })
      return "applied"
    case "RoleUpdated":
      await mergeProgramConfig(ctx, e, { [`role_${d.role}`]: d.newAuthority })
      return "applied"
    case "SuperAdminProposed":
      await mergeProgramConfig(ctx, e, { pendingSuperAdmin: d.proposed })
      return "applied"
    case "SuperAdminAccepted":
      await mergeProgramConfig(ctx, e, { superAdmin: d.newSuperAdmin, pendingSuperAdmin: null })
      return "applied"
    case "TreeCollectionInitialized":
      await mergeProgramConfig(ctx, e, { treeCollection: d.collection, treeCollectionUri: d.uri })
      return "applied"
    case "MilestoneCollectionInitialized":
      await mergeProgramConfig(ctx, e, { badgeCollection: d.collection, badgeCollectionUri: d.uri })
      return "applied"

    case "ValidatorApproved": {
      const wallet = str(d.validator)
      const accountHash = str(d.accountHash)
      const user = await userByAccountHash(ctx, accountHash)
      const existing = await ctx.db
        .query("onChainValidators")
        .withIndex("by_wallet", (q) => q.eq("wallet", wallet))
        .first()
      const row = {
        wallet,
        accountHash,
        userId: user?._id,
        isActive: true,
        badgeAsset: d.badgeAsset ?? undefined,
        approvedAt: at,
        revokedAt: undefined,
        lastSyncedSlot: e.slot,
      }
      if (existing) await ctx.db.patch(existing._id, row)
      else await ctx.db.insert("onChainValidators", row)
      if (user) {
        await ctx.db.patch(user._id, {
          isValidatorActive: true,
          validatorApprovedAt: at,
          badgeAsset: d.badgeAsset ?? undefined,
        })
      }
      return "applied"
    }
    case "ValidatorRevoked": {
      const wallet = str(d.validator)
      const existing = await ctx.db
        .query("onChainValidators")
        .withIndex("by_wallet", (q) => q.eq("wallet", wallet))
        .first()
      if (existing) {
        await ctx.db.patch(existing._id, { isActive: false, revokedAt: at, lastSyncedSlot: e.slot })
        if (existing.userId) await ctx.db.patch(existing.userId, { isValidatorActive: false })
      }
      return "applied"
    }

    case "TreeSubmitted": {
      const treePda = str(d.treePda)
      const treeIdHex = str(d.treeId)
      const tree =
        (await ctx.db
          .query("trees")
          .withIndex("by_treeIdBytesHex", (q) => q.eq("treeIdBytesHex", treeIdHex))
          .first()) ?? (await treeByPda(ctx, treePda))
      if (!tree) {
        throw new ConvexError(`TreeSubmitted for unknown tree id ${treeIdHex}`)
      }
      const firstTime = !tree.onChainPda
      await ctx.db.patch(tree._id, {
        onChainPda: treePda,
        onChainStatus: "pending",
        registrationStatus: "registered",
        submissionTx: e.signature,
        submissionSlot: e.slot,
        evidenceHashHex: d.evidenceHash,
        publicMetadataCid: d.metadataCid,
        replacesTreePda: d.replaces ?? undefined,
        approvalsCount: 0,
        rejectionsCount: 0,
        lastSyncedSlot: e.slot,
        lastSyncedAt: new Date().toISOString(),
      })
      await confirmMintRecord(ctx, treePda, e.signature)
      if (firstTime) {
        await bumpStat(ctx, "total_trees", 1)
        await bumpStat(ctx, "pending_trees", 1)
      }
      return "applied"
    }
    case "TreeReviewed": {
      const tree = await treeByPda(ctx, str(d.treePda))
      if (!tree) throw new ConvexError(`TreeReviewed for unknown tree ${d.treePda}`)
      if ((tree.lastSyncedSlot ?? 0) > e.slot) return "ignored"
      const newStatus = String(d.newStatus)
      const wasPending = (tree.onChainStatus ?? "pending") === "pending"
      await ctx.db.patch(tree._id, {
        onChainStatus: newStatus,
        status: newStatus === "verified" ? "verified" : tree.status,
        approvalsCount: Number(d.approvalsCount),
        rejectionsCount: Number(d.rejectionsCount),
        verifiedAt: newStatus === "verified" ? at : tree.verifiedAt,
        lastSyncedSlot: e.slot,
        lastSyncedAt: new Date().toISOString(),
      })
      const validator = await ctx.db
        .query("onChainValidators")
        .withIndex("by_wallet", (q) => q.eq("wallet", str(d.validator)))
        .first()
      if (validator?.userId) {
        const dup = await ctx.db
          .query("validations")
          .withIndex("by_txSignature", (q) => q.eq("txSignature", e.signature))
          .first()
        if (!dup) {
          await ctx.db.insert("validations", {
            treeId: tree._id,
            validatorId: validator.userId,
            validatorWallet: validator.wallet,
            approved: Boolean(d.approved),
            decision: d.approved ? "approve" : "reject",
            status: "on_chain",
            createdAt: at,
            txSignature: e.signature,
            slot: e.slot,
          })
        }
      }
      if (wasPending && newStatus !== "pending") {
        await bumpStat(ctx, "pending_trees", -1)
        if (newStatus === "verified") await bumpStat(ctx, "verified_trees", 1)
      }
      return "applied"
    }

    case "CertificateMinted": {
      const certificatePda = str(d.certificate)
      const existing = await ctx.db
        .query("certificates")
        .withIndex("by_certificatePda", (q) => q.eq("certificatePda", certificatePda))
        .first()
      if (existing) return "ignored"
      const number = Number(d.certificateNumber)
      const certificateId = certificateIdString(number)
      await ctx.db.insert("certificates", {
        certificatePda,
        certificateNumber: number,
        certificateId,
        treePda: str(d.treePda),
        treeIdHex: str(d.treeId),
        asset: str(d.asset),
        initialHolder: str(d.holder),
        currentHolder: str(d.holder),
        holderCheckedSlot: e.slot,
        accountHash: str(d.accountHash),
        metadataUri: str(d.metadataUri),
        status: "active",
        approvers: Array.isArray(d.approvers) ? d.approvers.map(String) : [],
        mintTx: e.signature,
        issuedAt: at,
        updatedAt: new Date().toISOString(),
      })
      const tree = await treeByPda(ctx, str(d.treePda))
      if (tree) {
        await ctx.db.patch(tree._id, {
          status: "minted",
          nftAssetAddress: d.asset,
          certificatePda,
          certificateId,
          certificateStatus: "active",
          mintTx: e.signature,
          mintSlot: e.slot,
          lastSyncedSlot: e.slot,
          lastSyncedAt: new Date().toISOString(),
        })
      }
      await confirmMintRecord(ctx, certificatePda, e.signature, d.asset)
      await bumpStat(ctx, "minted_trees", 1)
      return "applied"
    }
    case "CertificateStatusChanged": {
      const certificatePda = str(d.certificate)
      const seq = Number(d.seq)
      const dup = await ctx.db
        .query("certificateStatusHistory")
        .withIndex("by_certificate_seq", (q) => q.eq("certificatePda", certificatePda).eq("seq", seq))
        .first()
      if (dup) return "ignored"
      await ctx.db.insert("certificateStatusHistory", {
        certificatePda,
        seq,
        from: String(d.from),
        to: String(d.to),
        reasonCode: Number(d.reasonCode),
        actor: str(d.actor),
        replacementTree: d.replacementTree ?? undefined,
        txSignature: e.signature,
        slot: e.slot,
        timestamp: at,
      })
      const cert = await ctx.db
        .query("certificates")
        .withIndex("by_certificatePda", (q) => q.eq("certificatePda", certificatePda))
        .first()
      if (cert) await ctx.db.patch(cert._id, { status: String(d.to), updatedAt: new Date().toISOString() })
      const tree = await treeByPda(ctx, str(d.treePda))
      if (tree) {
        await ctx.db.patch(tree._id, {
          certificateStatus: String(d.to),
          replacedByTreePda: d.replacementTree ?? tree.replacedByTreePda,
        })
      }
      return "applied"
    }

    case "MilestoneBadgeClaimed": {
      const dup = await ctx.db
        .query("milestoneClaims")
        .withIndex("by_badgeAsset", (q) => q.eq("badgeAsset", str(d.badgeAsset)))
        .first()
      if (dup) return "ignored"
      const tier = Number(d.tier)
      await ctx.db.insert("milestoneClaims", {
        walletAddress: str(d.user),
        tier,
        badgeName: MILESTONE_NAMES[tier] ?? `Tier ${tier}`,
        badgeAsset: str(d.badgeAsset),
        treesVerified: Number(d.treesVerified),
        txSignature: e.signature,
        slot: e.slot,
        claimedAt: at,
      })
      return "applied"
    }
    case "MilestoneReached":
      return "ignored" // informational; claims are tracked via MilestoneBadgeClaimed
    default:
      return "ignored"
  }
}

// ─── naturre_clan ───────────────────────────────────────

async function applyClan(ctx: MutationCtx, e: EventCtx): Promise<"applied" | "ignored"> {
  const d = e.data
  const at = iso(d.timestamp, e.blockTime)
  const now = new Date().toISOString()
  switch (e.name) {
    case "ClanInitialized":
      await mergeProgramConfig(ctx, e, {
        superAdmin: d.superAdmin,
        attestor: d.attestor,
        maxTotalSupply: d.maxTotalSupply,
        isPaused: false,
        initializedAt: at,
      })
      return "applied"
    case "PauseToggled":
      await mergeProgramConfig(ctx, e, { isPaused: Boolean(d.isPaused) })
      return "applied"
    case "MaxTotalSupplyUpdated":
      await mergeProgramConfig(ctx, e, { maxTotalSupply: d.maxTotalSupply })
      return "applied"
    case "FeeConfigUpdated":
      await mergeProgramConfig(ctx, e, { fee: d.fee })
      return "applied"
    case "AuthorityUpdated":
      await mergeProgramConfig(ctx, e, { [`role_${d.role}`]: d.newAuthority })
      return "applied"
    case "SuperAdminProposed":
      await mergeProgramConfig(ctx, e, { pendingSuperAdmin: d.proposed })
      return "applied"
    case "SuperAdminAccepted":
      await mergeProgramConfig(ctx, e, { superAdmin: d.newSuperAdmin, pendingSuperAdmin: null })
      return "applied"

    case "CategoryInitialized": {
      const categoryId = Number(d.categoryId)
      const existing = await ctx.db
        .query("clanCategories")
        .withIndex("by_categoryId", (q) => q.eq("categoryId", categoryId))
        .first()
      const row = {
        categoryId,
        name: str(d.name),
        symbol: str(d.symbol),
        guardianTitle: typeof d.guardianTitle === "string" ? d.guardianTitle : existing?.guardianTitle ?? "",
        enabled: true,
        maxSupply: Number(d.maxSupply),
        minted: existing?.minted ?? 0,
        collectionUri: str(d.collectionUri),
        pda: typeof d.categoryPda === "string" ? d.categoryPda : existing?.pda,
        lastSyncedSlot: e.slot,
        updatedAt: now,
      }
      if (existing) await ctx.db.patch(existing._id, row)
      else await ctx.db.insert("clanCategories", row)
      return "applied"
    }
    case "CategoryUpdated": {
      const categoryId = Number(d.categoryId)
      const existing = await ctx.db
        .query("clanCategories")
        .withIndex("by_categoryId", (q) => q.eq("categoryId", categoryId))
        .first()
      if (!existing) throw new ConvexError(`CategoryUpdated for unknown category ${categoryId}`)
      if ((existing.lastSyncedSlot ?? 0) > e.slot) return "ignored"
      await ctx.db.patch(existing._id, {
        enabled: Boolean(d.enabled),
        collectionUri: str(d.collectionUri),
        lastSyncedSlot: e.slot,
        updatedAt: now,
      })
      return "applied"
    }

    case "MembershipRegistered": {
      const membershipPda = str(d.membership)
      const existing = await ctx.db
        .query("clanMemberships")
        .withIndex("by_membershipPda", (q) => q.eq("membershipPda", membershipPda))
        .first()
      const user = await userByAccountHash(ctx, str(d.accountHash))
      const base = {
        accountHash: str(d.accountHash),
        userId: user?._id,
        categoryId: Number(d.categoryId),
        serial: Number(d.serial),
        wallet: str(d.wallet),
        lastSyncedSlot: e.slot,
        updatedAt: now,
      }
      if (existing) await ctx.db.patch(existing._id, base)
      else
        await ctx.db.insert("clanMemberships", {
          membershipPda,
          ...base,
          mint: "",
          metadataUri: "",
          status: "active",
          mintTx: e.signature,
          mintSlot: e.slot,
        })
      return "applied"
    }
    case "BadgeMinted": {
      const membershipPda = str(d.membership)
      const existing = await ctx.db
        .query("clanMemberships")
        .withIndex("by_membershipPda", (q) => q.eq("membershipPda", membershipPda))
        .first()
      const patch = {
        mint: str(d.mint),
        tokenAccount: str(d.tokenAccount),
        wallet: str(d.wallet),
        categoryId: Number(d.categoryId),
        serial: Number(d.serial),
        metadataUri: str(d.metadataUri),
        mintTx: e.signature,
        mintSlot: e.slot,
        lastSyncedSlot: e.slot,
        updatedAt: now,
      }
      if (existing) await ctx.db.patch(existing._id, patch)
      else
        throw new ConvexError(`BadgeMinted before MembershipRegistered for ${membershipPda}`)
      const category = await ctx.db
        .query("clanCategories")
        .withIndex("by_categoryId", (q) => q.eq("categoryId", Number(d.categoryId)))
        .first()
      if (category && (category.lastSyncedSlot ?? 0) <= e.slot) {
        await ctx.db.patch(category._id, { minted: Number(d.categoryMinted), lastSyncedSlot: e.slot, updatedAt: now })
      }
      await mergeProgramConfig(ctx, e, { totalMinted: Number(d.totalMinted) })
      await confirmMintRecord(ctx, membershipPda, e.signature, d.mint)
      const jobs = await ctx.db
        .query("generationJobs")
        .withIndex("by_status", (q) => q.eq("status", "mint_pending"))
        .collect()
      for (const job of jobs) {
        if (job.membershipPda === membershipPda) {
          await ctx.db.patch(job._id, { status: "minted", mintTx: e.signature, mintAddress: d.mint, updatedAt: now })
        }
      }
      return "applied"
    }
    case "FeeCharged": {
      const existing = await ctx.db
        .query("clanMemberships")
        .withIndex("by_membershipPda", (q) => q.eq("membershipPda", str(d.membership)))
        .first()
      if (existing) await ctx.db.patch(existing._id, { feePaidLamports: String(d.lamports), updatedAt: now })
      return "applied"
    }
    case "MembershipStatusChanged": {
      const membershipPda = str(d.membership)
      const seq = Number(d.seq)
      const dup = await ctx.db
        .query("membershipStatusHistory")
        .withIndex("by_membership_seq", (q) => q.eq("membershipPda", membershipPda).eq("seq", seq))
        .first()
      if (dup) return "ignored"
      await ctx.db.insert("membershipStatusHistory", {
        membershipPda,
        seq,
        from: String(d.from),
        to: String(d.to),
        reasonCode: Number(d.reasonCode),
        actor: str(d.actor),
        txSignature: e.signature,
        slot: e.slot,
        timestamp: at,
      })
      const existing = await ctx.db
        .query("clanMemberships")
        .withIndex("by_membershipPda", (q) => q.eq("membershipPda", membershipPda))
        .first()
      if (existing) {
        await ctx.db.patch(existing._id, { status: String(d.to), lastStatusReason: Number(d.reasonCode), updatedAt: now })
      }
      return "applied"
    }
    default:
      return "ignored"
  }
}

// ─── Public (secret-guarded) API ────────────────────────

export const applyEvent = mutation({
  args: {
    syncSecret: v.string(),
    program: v.union(v.literal("naturre"), v.literal("naturre_clan")),
    name: v.string(),
    signature: v.string(),
    eventIndex: v.number(),
    slot: v.number(),
    blockTime: v.number(),
    data: v.any(),
  },
  handler: async (ctx, args) => {
    assertIndexerSecret(args.syncSecret)
    const key = `${args.signature}:${args.eventIndex}`
    const seen = await ctx.db
      .query("indexedEvents")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first()
    if (seen) return { result: "duplicate" as const }
    const e: EventCtx = {
      program: args.program,
      name: args.name,
      signature: args.signature,
      slot: args.slot,
      blockTime: args.blockTime,
      data: (args.data ?? {}) as Data,
    }
    const result = args.program === "naturre" ? await applyNaturre(ctx, e) : await applyClan(ctx, e)
    await ctx.db.insert("indexedEvents", {
      key,
      program: args.program,
      name: args.name,
      signature: args.signature,
      slot: args.slot,
      processedAt: new Date().toISOString(),
    })
    return { result }
  },
})

/** Authoritative account snapshot from the reconciler (overrides event-derived cache). */
export const applySnapshot = mutation({
  args: {
    syncSecret: v.string(),
    kind: v.union(v.literal("tree"), v.literal("certificate"), v.literal("membership"), v.literal("category")),
    address: v.string(),
    slot: v.number(),
    data: v.any(),
  },
  handler: async (ctx, args) => {
    assertIndexerSecret(args.syncSecret)
    const d = (args.data ?? {}) as Data
    const now = new Date().toISOString()
    switch (args.kind) {
      case "tree": {
        const tree =
          (await treeByPda(ctx, args.address)) ??
          (await ctx.db
            .query("trees")
            .withIndex("by_treeIdBytesHex", (q) => q.eq("treeIdBytesHex", str(d.treeId)))
            .first())
        if (!tree) return { result: "missing_offchain" as const }
        await ctx.db.patch(tree._id, {
          onChainPda: args.address,
          onChainStatus: String(d.status),
          status: d.certificate ? "minted" : d.status === "verified" ? "verified" : "pending",
          approvalsCount: Number(d.approvalsCount),
          rejectionsCount: Number(d.rejectionsCount),
          certificatePda: d.certificate ?? undefined,
          replacedByTreePda: d.replacedBy ?? undefined,
          registrationStatus: "registered",
          lastSyncedSlot: args.slot,
          lastSyncedAt: now,
        })
        return { result: "patched" as const }
      }
      case "certificate": {
        const cert = await ctx.db
          .query("certificates")
          .withIndex("by_certificatePda", (q) => q.eq("certificatePda", args.address))
          .first()
        if (!cert) return { result: "missing_offchain" as const }
        await ctx.db.patch(cert._id, { status: String(d.status), updatedAt: now })
        return { result: "patched" as const }
      }
      case "membership": {
        const m = await ctx.db
          .query("clanMemberships")
          .withIndex("by_membershipPda", (q) => q.eq("membershipPda", args.address))
          .first()
        if (!m) return { result: "missing_offchain" as const }
        await ctx.db.patch(m._id, {
          status: String(d.status),
          mint: str(d.mint),
          wallet: str(d.wallet),
          lastSyncedSlot: args.slot,
          updatedAt: now,
        })
        return { result: "patched" as const }
      }
      case "category": {
        const c = await ctx.db
          .query("clanCategories")
          .withIndex("by_categoryId", (q) => q.eq("categoryId", Number(d.categoryId)))
          .first()
        if (!c) return { result: "missing_offchain" as const }
        await ctx.db.patch(c._id, {
          ...(typeof d.name === "string" && d.name ? { name: d.name } : {}),
          ...(typeof d.symbol === "string" && d.symbol ? { symbol: d.symbol } : {}),
          ...(typeof d.guardianTitle === "string" ? { guardianTitle: d.guardianTitle } : {}),
          enabled: Boolean(d.enabled),
          minted: Number(d.minted),
          maxSupply: Number(d.maxSupply),
          collectionUri: str(d.collectionUri),
          pda: args.address,
          lastSyncedSlot: args.slot,
          updatedAt: now,
        })
        return { result: "patched" as const }
      }
    }
  },
})

/** Current holder of a (transferable) certificate asset, read from chain. */
export const recordOwnership = mutation({
  args: { syncSecret: v.string(), asset: v.string(), owner: v.string(), slot: v.number() },
  handler: async (ctx, args) => {
    assertIndexerSecret(args.syncSecret)
    const cert = await ctx.db
      .query("certificates")
      .withIndex("by_asset", (q) => q.eq("asset", args.asset))
      .first()
    if (!cert) return { changed: false }
    if ((cert.holderCheckedSlot ?? 0) > args.slot) return { changed: false }
    const changed = cert.currentHolder !== args.owner
    await ctx.db.patch(cert._id, { currentHolder: args.owner, holderCheckedSlot: args.slot })
    if (changed) {
      await ctx.db.insert("ownershipSnapshots", {
        asset: args.asset,
        owner: args.owner,
        slot: args.slot,
        observedAt: new Date().toISOString(),
      })
    }
    return { changed }
  },
})

export const saveCheckpoint = mutation({
  args: {
    syncSecret: v.string(),
    key: v.string(),
    lastSlot: v.number(),
    lastSignature: v.optional(v.string()),
    processedEventsCount: v.number(),
  },
  handler: async (ctx, args) => {
    assertIndexerSecret(args.syncSecret)
    const existing = await ctx.db
      .query("indexerState")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .first()
    const row = {
      key: args.key,
      lastSlot: args.lastSlot,
      lastSignature: args.lastSignature,
      processedEventsCount: args.processedEventsCount,
      updatedAt: new Date().toISOString(),
    }
    if (existing) {
      // Never move a checkpoint backwards.
      if (existing.lastSlot > args.lastSlot) return existing._id
      await ctx.db.patch(existing._id, row)
      return existing._id
    }
    return ctx.db.insert("indexerState", row)
  },
})

export const recordError = mutation({
  args: {
    syncSecret: v.string(),
    signature: v.string(),
    slot: v.optional(v.number()),
    eventName: v.string(),
    errorMessage: v.string(),
    rawEvent: v.string(),
  },
  handler: async (ctx, args) => {
    assertIndexerSecret(args.syncSecret)
    return ctx.db.insert("indexerErrors", {
      signature: args.signature,
      slot: args.slot,
      eventName: args.eventName,
      errorMessage: args.errorMessage.slice(0, 2000),
      rawEvent: args.rawEvent.slice(0, 10_000),
      resolved: false,
      timestamp: new Date().toISOString(),
    })
  },
})

export const getCheckpoint = query({
  args: { syncSecret: v.string(), key: v.string() },
  handler: async (ctx, args) => {
    assertIndexerSecret(args.syncSecret)
    return ctx.db
      .query("indexerState")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .first()
  },
})

export const listCertificateAssets = query({
  args: { syncSecret: v.string() },
  handler: async (ctx, args) => {
    assertIndexerSecret(args.syncSecret)
    const rows: Doc<"certificates">[] = await ctx.db.query("certificates").collect()
    return rows.map((c) => ({ asset: c.asset, currentHolder: c.currentHolder ?? null, holderCheckedSlot: c.holderCheckedSlot ?? 0 }))
  },
})

/** Public, non-sensitive indexer health (for the admin dashboard). */
export const indexerHealth = query({
  args: {},
  handler: async (ctx) => {
    const states = await ctx.db.query("indexerState").collect()
    const unresolved = await ctx.db
      .query("indexerErrors")
      .withIndex("by_resolved", (q) => q.eq("resolved", false))
      .take(101)
    return {
      checkpoints: states.map((s) => ({ key: s.key, lastSlot: s.lastSlot, processedEventsCount: s.processedEventsCount, updatedAt: s.updatedAt })),
      unresolvedErrors: unresolved.length > 100 ? "100+" : unresolved.length,
    }
  },
})

/** Indexed on-chain programme configs (public on-chain data; cache only). */
export const programConfigs = query({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("programConfigs").collect()
    return rows.map((r) => ({ program: r.program, isPaused: r.isPaused ?? false, data: JSON.parse(r.data), lastSyncedSlot: r.lastSyncedSlot, updatedAt: r.updatedAt }))
  },
})
