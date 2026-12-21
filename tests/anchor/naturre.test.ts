// @vitest-environment node
/**
 * Localnet integration tests for naturre_clan (Clan Identity NFT) and naturre (Tree Certificate NFT).
 * Runs against a real solana-test-validator started by `anchor test` (see Anchor.toml).
 */
import { describe, it, expect, beforeAll } from "vitest"
import { Keypair, PublicKey, SystemProgram } from "@solana/web3.js"
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  ExtensionType,
  TOKEN_2022_PROGRAM_ID,
  createApproveCheckedInstruction,
  createAssociatedTokenAccountIdempotentInstruction,
  createBurnCheckedInstruction,
  createTransferCheckedInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  getExtensionTypes,
  getMint,
  getTokenMetadata,
} from "@solana/spl-token"
import { createUmi } from "@metaplex-foundation/umi-bundle-defaults"
import { mplCore, fetchAsset, transferV1 } from "@metaplex-foundation/mpl-core"
import { createSignerFromKeypair, signerIdentity, publicKey as umiPk } from "@metaplex-foundation/umi"
import { fromWeb3JsKeypair } from "@metaplex-foundation/umi-web3js-adapters"
import manifest from "../fixtures/accounts/manifest.json"
import { BN, P, MPL_CORE, badgeAccounts, cu, expectFail, fund, hashArr, mintBadge, randomHash, sendTx, setup } from "./helpers"
import { Transaction } from "@solana/web3.js"
import clanIdlJson from "../../lib/solana/idl/naturre_clan.json"
import naturreIdlJson from "../../lib/solana/idl/naturre.json"
import { buildClanMintTx, buildMintCertificateTx, buildSubmitTreeTx, certificatePreflight, programs as serverPrograms, verifyLandedTransaction } from "../../lib/server/solana"
import { NaturreIndexer } from "../../server/indexer/indexer"
import { NaturreLogParser } from "../../server/indexer/parser"
import { MemorySink } from "../../server/indexer/sink"
import { trackOwnership } from "../../server/indexer/reconciler"

const { connection, clan, naturre, admin } = setup()
const CLAN = clan.programId
const NAT = naturre.programId
const PYTH = manifest.accounts as Record<string, string>
const FEED_ID = Array.from(Buffer.from(manifest.feedId, "hex"))
const pk = (s: string) => new PublicKey(s)

// Actors
const attestor = Keypair.generate()
const cfgAuth = Keypair.generate()
const feeAuth = Keypair.generate()
const modAuth = Keypair.generate()
const pauseAuth = Keypair.generate()
const verifierMgr = Keypair.generate()
const lifecycleAuth = Keypair.generate()
const stranger = Keypair.generate()
const wA1 = Keypair.generate() // user A, wallet 1
const wA2 = Keypair.generate() // user A, wallet 2
const wB = Keypair.generate() // user B (no clan membership)
const wD = Keypair.generate() // user D (fee tests)
const V1 = Keypair.generate()
const V2 = Keypair.generate()
const V3 = Keypair.generate()
const VA = Keypair.generate() // Nature Hero whose Naturre identity == user A (conflict of interest)
const VB = Keypair.generate() // hero with credential badge
const hA = randomHash()
const hB = randomHash()
const hD = randomHash()
const hV1 = randomHash()
const hV2 = randomHash()
const hV3 = randomHash()
const hVB = randomHash()
const TERRA = 1
const SYLVA = 2
const CAPTEST = 9

const clanConfig = P.clanConfigPda(CLAN)
const protocolConfig = P.protocolConfigPda(NAT)

beforeAll(async () => {
  await fund(connection, [attestor, cfgAuth, feeAuth, modAuth, pauseAuth, verifierMgr, lifecycleAuth, stranger, wA1, wA2, wB, wD, V1, V2, V3, VA, VB])
})

// ───────────────────────────── Clan Identity NFT ─────────────────────────────
describe("Clan Identity NFT (naturre_clan)", () => {
  const initParams = {
    configAuthority: cfgAuth.publicKey,
    feeAuthority: feeAuth.publicKey,
    moderationAuthority: modAuth.publicKey,
    pauseAuthority: pauseAuth.publicKey,
    attestor: attestor.publicKey,
    maxTotalSupply: 4444,
  }

  it("rejects initialization by a signer that is not the upgrade authority", async () => {
    await expectFail(
      clan.methods.initializeClan(initParams)
        .accountsPartial({ superAdmin: stranger.publicKey, config: clanConfig, programData: P.programDataPda(CLAN) })
        .signers([stranger]).rpc(),
      "NotUpgradeAuthority",
    )
  })

  it("initializes with the upgrade authority as super admin", async () => {
    await clan.methods.initializeClan(initParams)
      .accountsPartial({ superAdmin: admin.publicKey, config: clanConfig, programData: P.programDataPda(CLAN) })
      .rpc()
    const c = await clan.account.clanConfig.fetch(clanConfig)
    expect(c.superAdmin.toBase58()).toBe(admin.publicKey.toBase58())
    expect(c.attestor.toBase58()).toBe(attestor.publicKey.toBase58())
    expect(c.maxTotalSupply).toBe(4444)
    expect(c.fee.mode).toEqual({ disabled: {} })
  })

  it("prevents re-initialization", async () => {
    await expectFail(
      clan.methods.initializeClan(initParams)
        .accountsPartial({ superAdmin: admin.publicKey, config: clanConfig, programData: P.programDataPda(CLAN) }).rpc(),
      "already in use",
    )
  })

  const cat = (id: number, name: string, symbol: string, title: string, maxSupply: number) => ({
    categoryId: id, name, symbol, guardianTitle: title, maxSupply, collectionUri: `ipfs://bafytestcollection${id}`, enabled: true,
  })
  const initCategory = (p: ReturnType<typeof cat>, signer = cfgAuth) =>
    clan.methods.initCategory(p)
      .accountsPartial({ configAuthority: signer.publicKey, config: clanConfig, category: P.clanCategoryPda(CLAN, p.categoryId) })
      .signers([signer]).rpc()

  it("rejects category initialization by an unauthorized signer", async () => {
    await expectFail(initCategory(cat(TERRA, "Terra", "NTRA", "Guardian of the Earth", 2222), stranger), "Unauthorized")
  })

  it("rejects non-ipfs collection URIs", async () => {
    await expectFail(
      initCategory({ ...cat(TERRA, "Terra", "NTRA", "Guardian of the Earth", 2222), collectionUri: "https://example.com/c.json" }),
      "InvalidMetadataUri",
    )
  })

  it("configures Terra and Sylva at 2,222 each (4,444 combined)", async () => {
    await initCategory(cat(TERRA, "Terra", "NTRA", "Guardian of the Earth", 2222))
    await initCategory(cat(SYLVA, "Sylva", "NSYL", "Guardian of the Forest", 2222))
    const terra = await clan.account.clanCategory.fetch(P.clanCategoryPda(CLAN, TERRA))
    const sylva = await clan.account.clanCategory.fetch(P.clanCategoryPda(CLAN, SYLVA))
    expect([terra.name, terra.maxSupply, terra.minted]).toEqual(["Terra", 2222, 0])
    expect([sylva.name, sylva.maxSupply, sylva.guardianTitle]).toEqual(["Sylva", 2222, "Guardian of the Forest"])
    const c = await clan.account.clanConfig.fetch(clanConfig)
    expect(c.allocatedSupply).toBe(4444)
  })

  it("rejects any additional category that would exceed the 4,444 combined cap", async () => {
    await expectFail(initCategory(cat(3, "Extra", "NEXT", "Extra", 1)), "SupplyAllocationExceeded")
  })

  let terraA: Awaited<ReturnType<typeof mintBadge>>

  it("mints a non-transferable Terra badge for an attested account", async () => {
    terraA = await mintBadge(clan, { wallet: wA1, attestor, accountHash: hA, categoryId: TERRA })
    const mint = await getMint(connection, terraA.badgeMint, "confirmed", TOKEN_2022_PROGRAM_ID)
    expect(getExtensionTypes(mint.tlvData)).toContain(ExtensionType.NonTransferable)
    expect(getExtensionTypes(mint.tlvData)).toContain(ExtensionType.MetadataPointer)
    expect(mint.supply).toBe(BigInt(1))
    expect(mint.decimals).toBe(0)
    expect(mint.mintAuthority).toBeNull()
    expect(mint.freezeAuthority).toBeNull()
    const md = await getTokenMetadata(connection, terraA.badgeMint, "confirmed", TOKEN_2022_PROGRAM_ID)
    expect(md?.name).toBe("Terra #0001")
    expect(md?.symbol).toBe("NTRA")
    expect(md?.uri.startsWith("ipfs://")).toBe(true)
    expect(md?.updateAuthority?.toBase58()).toBe(clanConfig.toBase58())
    expect(Object.fromEntries(md!.additionalMetadata)).toMatchObject({ badge_type: "Clan Identity", category_id: "1", character: "Terra", transferability: "Non-transferable" })
    const ata = await getAccount(connection, terraA.badgeTokenAccount, "confirmed", TOKEN_2022_PROGRAM_ID)
    expect(ata.amount).toBe(BigInt(1))
    expect(ata.owner.toBase58()).toBe(wA1.publicKey.toBase58())
    const m = await clan.account.membership.fetch(terraA.membership)
    expect(m.serial).toBe(1)
    expect(m.status).toEqual({ active: {} })
    expect(m.mint.toBase58()).toBe(terraA.badgeMint.toBase58())
    const terra = await clan.account.clanCategory.fetch(P.clanCategoryPda(CLAN, TERRA))
    expect(terra.minted).toBe(1)
  })

  it("rejects a second Terra claim for the same account from a different wallet", async () => {
    await expectFail(mintBadge(clan, { wallet: wA2, attestor, accountHash: hA, categoryId: TERRA }), "already in use")
  })

  it("allows the same account to claim a different category (Sylva)", async () => {
    const r = await mintBadge(clan, { wallet: wA2, attestor, accountHash: hA, categoryId: SYLVA })
    const md = await getTokenMetadata(connection, r.badgeMint, "confirmed", TOKEN_2022_PROGRAM_ID)
    expect(md?.name).toBe("Sylva #0001")
  })

  it("rejects mints without the configured attestor signature", async () => {
    await expectFail(mintBadge(clan, { wallet: wB, attestor: stranger, accountHash: hB, categoryId: TERRA }), "InvalidAttestor")
  })

  it("rejects zero identity hashes and non-ipfs metadata URIs", async () => {
    await expectFail(mintBadge(clan, { wallet: wB, attestor, accountHash: new Uint8Array(32), categoryId: TERRA }), "InvalidAccountHash")
    await expectFail(mintBadge(clan, { wallet: wB, attestor, accountHash: hB, categoryId: TERRA, uri: "https://evil.example/x.json" }), "InvalidMetadataUri")
  })

  it("blocks direct token transfers (Token-2022 NonTransferable)", async () => {
    const dest = getAssociatedTokenAddressSync(terraA.badgeMint, wB.publicKey, false, TOKEN_2022_PROGRAM_ID)
    await sendTx(connection, [createAssociatedTokenAccountIdempotentInstruction(wB.publicKey, dest, wB.publicKey, terraA.badgeMint, TOKEN_2022_PROGRAM_ID)], [wB])
    await expectFail(
      sendTx(connection, [createTransferCheckedInstruction(terraA.badgeTokenAccount, terraA.badgeMint, dest, wA1.publicKey, 1, 0, [], TOKEN_2022_PROGRAM_ID)], [wA1]),
      "0x25", "Transfer is disabled",
    )
  })

  it("blocks delegated transfers", async () => {
    const dest = getAssociatedTokenAddressSync(terraA.badgeMint, wB.publicKey, false, TOKEN_2022_PROGRAM_ID)
    // Approving may succeed, but the delegate still cannot move the token.
    await sendTx(connection, [createApproveCheckedInstruction(terraA.badgeTokenAccount, terraA.badgeMint, wB.publicKey, wA1.publicKey, 1, 0, [], TOKEN_2022_PROGRAM_ID)], [wA1]).catch(() => undefined)
    await expectFail(
      sendTx(connection, [createTransferCheckedInstruction(terraA.badgeTokenAccount, terraA.badgeMint, dest, wB.publicKey, 1, 0, [], TOKEN_2022_PROGRAM_ID)], [wB]),
      "0x25", "Transfer is disabled", "owner does not match", "0x4",
    )
    const ata = await getAccount(connection, terraA.badgeTokenAccount, "confirmed", TOKEN_2022_PROGRAM_ID)
    expect(ata.amount).toBe(BigInt(1))
  })

  it("keeps membership and consumed entitlement after the holder burns the badge", async () => {
    await sendTx(connection, [createBurnCheckedInstruction(terraA.badgeTokenAccount, terraA.badgeMint, wA1.publicKey, 1, 0, [], TOKEN_2022_PROGRAM_ID)], [wA1])
    const ata = await getAccount(connection, terraA.badgeTokenAccount, "confirmed", TOKEN_2022_PROGRAM_ID)
    expect(ata.amount).toBe(BigInt(0))
    const m = await clan.account.membership.fetch(terraA.membership)
    expect(m.status).toEqual({ active: {} })
    await expectFail(mintBadge(clan, { wallet: wA1, attestor, accountHash: hA, categoryId: TERRA }), "already in use")
    const terra = await clan.account.clanCategory.fetch(P.clanCategoryPda(CLAN, TERRA))
    expect(terra.minted).toBe(1) // burning does not free supply
  })

  it("rejects mints into a disabled category and accepts them again once re-enabled", async () => {
    const upd = (enabled: boolean) => clan.methods.updateCategory(enabled, null)
      .accountsPartial({ configAuthority: cfgAuth.publicKey, config: clanConfig, category: P.clanCategoryPda(CLAN, SYLVA) })
      .signers([cfgAuth]).rpc()
    await upd(false)
    await expectFail(mintBadge(clan, { wallet: wB, attestor, accountHash: randomHash(), categoryId: SYLVA }), "CategoryDisabled")
    await upd(true)
  })

  it("enforces per-category supply caps on-chain", async () => {
    await expectFail(
      clan.methods.setMaxTotalSupply(4000).accountsPartial({ superAdmin: admin.publicKey, config: clanConfig }).rpc(),
      "InvalidSupply",
    )
    await clan.methods.setMaxTotalSupply(4446).accountsPartial({ superAdmin: admin.publicKey, config: clanConfig }).rpc()
    await initCategory(cat(CAPTEST, "CapTest", "NCAP", "Supply cap test", 2))
    await mintBadge(clan, { wallet: wB, attestor, accountHash: randomHash(), categoryId: CAPTEST })
    await mintBadge(clan, { wallet: wB, attestor, accountHash: randomHash(), categoryId: CAPTEST })
    await expectFail(mintBadge(clan, { wallet: wB, attestor, accountHash: randomHash(), categoryId: CAPTEST }), "CategorySupplyExhausted")
    const c = await clan.account.clanCategory.fetch(P.clanCategoryPda(CLAN, CAPTEST))
    expect(c.minted).toBe(2)
  })

  const moderate = (kind: "revoke" | "restore", membership: PublicKey, signer = modAuth, seq?: number) => {
    const m = kind === "revoke" ? clan.methods.revokeMembership : clan.methods.restoreMembership
    return (async () => {
      const cur = await clan.account.membership.fetch(membership)
      const next = seq ?? cur.statusSeq + 1
      return m(7, hashArr(randomHash()))
        .accountsPartial({
          moderationAuthority: signer.publicKey, config: clanConfig, membership,
          statusRecord: P.membershipStatusPda(CLAN, membership, next),
        })
        .signers([signer]).rpc()
    })()
  }

  it("pause: blocks minting, allows moderation; only pause authority may toggle", async () => {
    await expectFail(clan.methods.setPause(true).accountsPartial({ authority: stranger.publicKey, config: clanConfig }).signers([stranger]).rpc(), "Unauthorized")
    await clan.methods.setPause(true).accountsPartial({ authority: pauseAuth.publicKey, config: clanConfig }).signers([pauseAuth]).rpc()
    await expectFail(mintBadge(clan, { wallet: wB, attestor, accountHash: randomHash(), categoryId: SYLVA }), "Paused")
    await moderate("revoke", terraA.membership) // moderation still works while paused
    await clan.methods.setPause(false).accountsPartial({ authority: pauseAuth.publicKey, config: clanConfig }).signers([pauseAuth]).rpc()
  })

  it("revocation is status-based, recorded, and does not reopen the entitlement", async () => {
    const m = await clan.account.membership.fetch(terraA.membership)
    expect(m.status).toEqual({ revoked: {} })
    expect(m.revocationCount).toBe(1)
    const rec = await clan.account.membershipStatusRecord.fetch(P.membershipStatusPda(CLAN, terraA.membership, 1))
    expect([rec.from, rec.to, rec.reasonCode]).toEqual([{ active: {} }, { revoked: {} }, 7])
    await expectFail(moderate("revoke", terraA.membership), "InvalidStatusTransition")
    await expectFail(mintBadge(clan, { wallet: wA2, attestor, accountHash: hA, categoryId: TERRA }), "already in use")
  })

  it("only the moderation authority can revoke or restore", async () => {
    await expectFail(moderate("restore", terraA.membership, stranger), "Unauthorized")
  })

  it("restores recognition without minting or changing mint history", async () => {
    const before = await clan.account.membership.fetch(terraA.membership)
    await moderate("restore", terraA.membership)
    const after = await clan.account.membership.fetch(terraA.membership)
    expect(after.status).toEqual({ restored: {} })
    expect(after.restorationCount).toBe(1)
    expect(after.mint.toBase58()).toBe(before.mint.toBase58())
    expect(after.mintedAt.toString()).toBe(before.mintedAt.toString())
    expect(after.serial).toBe(before.serial)
    await expectFail(moderate("restore", terraA.membership), "InvalidStatusTransition")
    const terra = await clan.account.clanCategory.fetch(P.clanCategoryPda(CLAN, TERRA))
    expect(terra.minted).toBe(1)
  })

  describe("USD $1 SOL fee (Pyth PriceUpdateV2)", () => {
    const treasury = Keypair.generate().publicKey
    const fee = {
      mode: { pythSolUsd: {} }, usdMicros: new BN(1_000_000), priceFeedId: FEED_ID, maxPriceAgeSecs: 3600,
      maxConfBps: 200, minLamports: new BN(1), maxLamports: new BN(1_000_000_000), treasury,
    }
    const setFee = (f: any, signer = feeAuth) =>
      clan.methods.setFeeConfig(f).accountsPartial({ feeAuthority: signer.publicKey, config: clanConfig }).signers([signer]).rpc()

    it("rejects fee changes from non-fee authorities and invalid policies", async () => {
      await expectFail(setFee(fee, stranger), "Unauthorized")
      await expectFail(setFee({ ...fee, maxPriceAgeSecs: 0 }), "InvalidFeeConfig")
      await expectFail(setFee({ ...fee, maxConfBps: 5000 }), "InvalidFeeConfig")
      await expectFail(setFee({ ...fee, treasury: PublicKey.default }), "InvalidFeeConfig")
    })

    it("enables the fee and rejects missing, stale, partial, wide or mismatched price data atomically", async () => {
      await setFee(fee)
      const before = await connection.getBalance(treasury)
      await expectFail(mintBadge(clan, { wallet: wD, attestor, accountHash: hD, categoryId: SYLVA }), "PriceAccountRequired")
      await expectFail(mintBadge(clan, { wallet: wD, attestor, accountHash: hD, categoryId: SYLVA, priceUpdate: pk(PYTH["pyth-fresh"]), treasury: stranger.publicKey }), "InvalidTreasury")
      await expectFail(mintBadge(clan, { wallet: wD, attestor, accountHash: hD, categoryId: SYLVA, priceUpdate: pk(PYTH["pyth-stale"]), treasury }), "StalePrice")
      await expectFail(mintBadge(clan, { wallet: wD, attestor, accountHash: hD, categoryId: SYLVA, priceUpdate: pk(PYTH["pyth-partial"]), treasury }), "PriceNotFullyVerified")
      await expectFail(mintBadge(clan, { wallet: wD, attestor, accountHash: hD, categoryId: SYLVA, priceUpdate: pk(PYTH["pyth-wide-conf"]), treasury }), "PriceConfidenceTooWide")
      await expectFail(mintBadge(clan, { wallet: wD, attestor, accountHash: hD, categoryId: SYLVA, priceUpdate: stranger.publicKey, treasury }), "InvalidPriceAccount")
      expect(await connection.getBalance(treasury)).toBe(before)
      const { membership } = badgeAccounts(CLAN, wD.publicKey, hD, SYLVA)
      expect(await connection.getAccountInfo(membership)).toBeNull() // entitlement not consumed
    })

    it("rejects a payer who cannot cover the fee without consuming the entitlement", async () => {
      const poor = Keypair.generate()
      await fund(connection, [poor], 0.02) // covers rent, not rent + $1 fee at $150/SOL? -> fee ≈ 0.0067 SOL
      const h = randomHash()
      // drain to just above rent needs so the fee transfer fails
      const bal = await connection.getBalance(poor.publicKey)
      await sendTx(connection, [SystemProgram.transfer({ fromPubkey: poor.publicKey, toPubkey: stranger.publicKey, lamports: bal - 9_000_000 })], [poor])
      await expectFail(mintBadge(clan, { wallet: poor, attestor, accountHash: h, categoryId: SYLVA, priceUpdate: pk(PYTH["pyth-fresh"]), treasury }), "insufficient", "0x1")
      const { membership } = badgeAccounts(CLAN, poor.publicKey, h, SYLVA)
      expect(await connection.getAccountInfo(membership)).toBeNull()
    })

    it("charges exactly the USD $1 equivalent to the treasury in the mint transaction", async () => {
      const before = await connection.getBalance(treasury)
      const r = await mintBadge(clan, { wallet: wD, attestor, accountHash: hD, categoryId: SYLVA, priceUpdate: pk(PYTH["pyth-fresh"]), treasury })
      const after = await connection.getBalance(treasury)
      expect(after - before).toBe(6_666_667) // $1 / $150 per SOL, rounded up
      const m = await clan.account.membership.fetch(r.membership)
      expect(m.feePaidLamports.toNumber()).toBe(6_666_667)
    })

    it("returns to disabled fee mode", async () => {
      await setFee({ ...fee, mode: { disabled: {} } })
      const c = await clan.account.clanConfig.fetch(clanConfig)
      expect(c.fee.mode).toEqual({ disabled: {} })
    })
  })

  it("authority rotation: only super admin sets roles; two-step super admin transfer", async () => {
    await expectFail(
      clan.methods.setAuthority({ moderation: {} }, stranger.publicKey).accountsPartial({ superAdmin: stranger.publicKey, config: clanConfig }).signers([stranger]).rpc(),
      "Unauthorized",
    )
    const next = Keypair.generate()
    await fund(connection, [next], 1)
    await clan.methods.proposeSuperAdmin(next.publicKey).accountsPartial({ superAdmin: admin.publicKey, config: clanConfig }).rpc()
    await expectFail(clan.methods.acceptSuperAdmin().accountsPartial({ newSuperAdmin: stranger.publicKey, config: clanConfig }).signers([stranger]).rpc(), "NoPendingSuperAdmin")
    await clan.methods.acceptSuperAdmin().accountsPartial({ newSuperAdmin: next.publicKey, config: clanConfig }).signers([next]).rpc()
    expect((await clan.account.clanConfig.fetch(clanConfig)).superAdmin.toBase58()).toBe(next.publicKey.toBase58())
    await clan.methods.proposeSuperAdmin(admin.publicKey).accountsPartial({ superAdmin: next.publicKey, config: clanConfig }).signers([next]).rpc()
    await clan.methods.acceptSuperAdmin().accountsPartial({ newSuperAdmin: admin.publicKey, config: clanConfig }).rpc()
  })
})

// ───────────────────────────── Tree Certificate NFT ─────────────────────────────
describe("Tree Certificate NFT (naturre)", () => {
  const treeCollection = Keypair.generate()
  const badgeCollection = Keypair.generate()
  const initParams = {
    verifierManager: verifierMgr.publicKey, lifecycleAuthority: lifecycleAuth.publicKey, pauseAuthority: pauseAuth.publicKey,
    feeAuthority: feeAuth.publicKey, attestor: attestor.publicKey, requiredApprovals: 2, requireClanMembership: true,
  }
  const init = (signer: Keypair | null, params = initParams) => {
    const b = naturre.methods.initializeProtocol(params)
      .accountsPartial({ superAdmin: (signer ?? admin).publicKey, protocolConfig, programData: P.programDataPda(NAT) })
    return signer ? b.signers([signer]).rpc() : b.rpc()
  }

  it("rejects initialization by a non upgrade authority and invalid approval thresholds", async () => {
    await expectFail(init(stranger), "NotUpgradeAuthority")
    await expectFail(init(null, { ...initParams, requiredApprovals: 1 }), "InvalidRequiredApprovals")
  })

  it("initializes with separated roles", async () => {
    await init(null)
    const c = await naturre.account.protocolConfig.fetch(protocolConfig)
    expect(c.superAdmin.toBase58()).toBe(admin.publicKey.toBase58())
    expect(c.verifierManager.toBase58()).toBe(verifierMgr.publicKey.toBase58())
    expect(c.requiredApprovals).toBe(2)
    expect(c.requireClanMembership).toBe(true)
  })

  const initColl = (kind: "tree" | "milestone", coll: Keypair, signer: Keypair | null, uri = "ipfs://bafytestcertcollection") => {
    const m = kind === "tree" ? naturre.methods.initializeTreeCollection : naturre.methods.initializeMilestoneCollection
    const b = m(kind === "tree" ? "Naturre Tree Certificates" : "Naturre Milestones", uri)
      .accountsPartial({ superAdmin: (signer ?? admin).publicKey, protocolConfig, collection: coll.publicKey, mplCoreProgram: MPL_CORE })
    return b.signers(signer ? [signer, coll] : [coll]).rpc()
  }

  it("creates collections only by super admin with ipfs metadata", async () => {
    await expectFail(initColl("tree", treeCollection, stranger), "Unauthorized")
    await expectFail(initColl("tree", treeCollection, null, "https://x.example/c.json"), "InvalidMetadataUri")
    await initColl("tree", treeCollection, null)
    await initColl("milestone", badgeCollection, null)
  })

  const approve = (v: Keypair, h: Uint8Array, signer = verifierMgr, badge?: Keypair) =>
    naturre.methods.approveValidator(hashArr(h), badge ? "Nature Hero Credential" : null, badge ? "ipfs://bafytestherobadge" : null)
      .accountsPartial({
        admin: signer.publicKey, protocolConfig, validator: v.publicKey, validatorProfile: P.validatorPda(NAT, v.publicKey),
        badgeAsset: badge?.publicKey ?? null, mplCoreProgram: badge ? MPL_CORE : null,
      })
      .signers(badge ? [signer, badge] : [signer]).rpc()
  const revoke = (v: Keypair, badge: PublicKey | null = null, signer = verifierMgr) =>
    naturre.methods.revokeValidator()
      .accountsPartial({
        admin: signer.publicKey, protocolConfig, validator: v.publicKey, validatorProfile: P.validatorPda(NAT, v.publicKey),
        badgeAsset: badge, mplCoreProgram: badge ? MPL_CORE : null,
      })
      .signers([signer]).rpc()

  it("approves Nature Heroes only via the verifier manager", async () => {
    await expectFail(approve(V1, hV1, stranger), "Unauthorized")
    await approve(V1, hV1)
    await approve(V2, hV2)
    await approve(V3, hV3)
    await approve(VA, hA) // a hero who is also user A
    await expectFail(approve(V1, hV1), "ValidatorAlreadyActive")
  })

  it("issues a soulbound hero badge that cannot be transferred and is burned on revocation", async () => {
    const badge = Keypair.generate()
    await approve(VB, hVB, verifierMgr, badge)
    const umi = createUmi(connection.rpcEndpoint, "confirmed").use(mplCore())
    umi.use(signerIdentity(createSignerFromKeypair(umi, fromWeb3JsKeypair(VB))))
    const before = await fetchAsset(umi, umiPk(badge.publicKey.toBase58()))
    expect(before.permanentFreezeDelegate?.frozen).toBe(true)
    expect(before.owner).toBe(VB.publicKey.toBase58())
    // The owner's own transfer is rejected by Core's permanent freeze (Core reports InvalidAuthority 0x9 / AssetIsFrozen).
    await expectFail(transferV1(umi, { asset: umiPk(badge.publicKey.toBase58()), newOwner: umiPk(wB.publicKey.toBase58()) }).sendAndConfirm(umi), "0x9", "Invalid Authority", "frozen")
    expect((await fetchAsset(umi, umiPk(badge.publicKey.toBase58()))).owner).toBe(VB.publicKey.toBase58())
    await expectFail(revoke(VB, null), "BadgeAccountRequired")
    await revoke(VB, badge.publicKey)
    expect(await connection.getAccountInfo(badge.publicKey).then((a) => a === null || a.data[0] === 0)).toBe(true)
    const prof = await naturre.account.validatorProfile.fetch(P.validatorPda(NAT, VB.publicKey))
    expect(prof.isActive).toBe(false)
    expect(prof.badgeAsset).toBeNull()
  })

  const submit = (o: { wallet: Keypair; hash: Uint8Array; treeId?: Uint8Array; evidence?: Uint8Array; attestorKp?: Keypair; replaces?: PublicKey | null }) => {
    const treeId = o.treeId ?? randomHash()
    const evidence = o.evidence ?? randomHash()
    const tree = P.treePda(NAT, treeId)
    return {
      tree, treeId, evidence,
      send: () => naturre.methods.submitTree({
        treeId: hashArr(treeId), planterAccountHash: hashArr(o.hash), evidenceHash: hashArr(evidence),
        locationCommitment: hashArr(randomHash()), projectType: 1, metadataCid: "bafytesttreepublicmetadata", replaces: o.replaces ?? null,
      }).accountsPartial({
        planter: o.wallet.publicKey, attestor: (o.attestorKp ?? attestor).publicKey, protocolConfig, treeRecord: tree,
        evidenceRecord: P.evidencePda(NAT, evidence), userStats: P.userStatsPda(NAT, o.wallet.publicKey), originalTree: o.replaces ?? null,
      }).signers([o.wallet, o.attestorKp ?? attestor]).rpc(),
    }
  }
  const review = (v: Keypair, tree: PublicKey, planter: PublicKey, approveVote = true) =>
    naturre.methods.reviewTree(approveVote, hashArr(randomHash()))
      .accountsPartial({
        validator: v.publicKey, protocolConfig, validatorProfile: P.validatorPda(NAT, v.publicKey), treeRecord: tree,
        voteRecord: P.votePda(NAT, tree, v.publicKey), userStats: P.userStatsPda(NAT, planter),
      }).signers([v]).rpc()

  let T1: ReturnType<typeof submit>
  let T2: ReturnType<typeof submit>
  let T3: ReturnType<typeof submit>

  it("registers trees only with the Naturre attestor co-signature", async () => {
    await expectFail(submit({ wallet: wA1, hash: hA, attestorKp: stranger }).send(), "InvalidAttestor")
    T1 = submit({ wallet: wA1, hash: hA })
    await T1.send()
    const t = await naturre.account.treeRecord.fetch(T1.tree)
    expect(t.status).toEqual({ pending: {} })
    expect(Buffer.from(t.treeId).equals(Buffer.from(T1.treeId))).toBe(true)
  })

  it("enforces global Tree ID uniqueness across wallets and evidence reuse", async () => {
    await expectFail(submit({ wallet: wB, hash: hB, treeId: T1.treeId }).send(), "already in use")
    await expectFail(submit({ wallet: wB, hash: hB, evidence: T1.evidence }).send(), "already in use")
  })

  it("blocks self-validation by Naturre identity (not just wallet) and unapproved verifiers", async () => {
    await expectFail(review(VA, T1.tree, wA1.publicKey), "SelfValidationNotAllowed")
    await expectFail(review(wA1, T1.tree, wA1.publicKey), "SelfValidationNotAllowed", "AccountNotInitialized", "3012")
    await expectFail(review(stranger, T1.tree, wA1.publicKey), "AccountNotInitialized", "3012")
  })

  it("requires two distinct Nature Hero approvals; duplicate and revoked votes fail", async () => {
    await review(V1, T1.tree, wA1.publicKey)
    await expectFail(review(V1, T1.tree, wA1.publicKey), "already in use")
    let t = await naturre.account.treeRecord.fetch(T1.tree)
    expect(t.status).toEqual({ pending: {} })
    await review(V2, T1.tree, wA1.publicKey)
    t = await naturre.account.treeRecord.fetch(T1.tree)
    expect(t.status).toEqual({ verified: {} })
    await expectFail(review(V3, T1.tree, wA1.publicKey), "TreeNotPending")
    await expectFail(review(VB, T1.tree, wA1.publicKey), "ValidatorNotActive")
  })

  it("records rejections", async () => {
    const tr = submit({ wallet: wB, hash: hB })
    await tr.send()
    await review(V1, tr.tree, wB.publicKey, false)
    await review(V2, tr.tree, wB.publicKey, false)
    expect((await naturre.account.treeRecord.fetch(tr.tree)).status).toEqual({ rejected: {} })
  })

  const mintCert = (o: { tree: PublicKey; holder: Keypair; hash: Uint8Array; membership: PublicKey | null; va: Keypair; vb: Keypair; attestorKp?: Keypair; asset?: Keypair; planter?: PublicKey }) => {
    const asset = o.asset ?? Keypair.generate()
    return naturre.methods.mintCertificate({ accountHash: hashArr(o.hash), metadataUri: "ipfs://bafytestcertificatemetadata" })
      .accountsPartial({
        holder: o.holder.publicKey, attestor: (o.attestorKp ?? attestor).publicKey, protocolConfig, treeRecord: o.tree,
        certificate: P.certificatePda(NAT, o.tree), clanMembership: o.membership,
        voteA: P.votePda(NAT, o.tree, o.va.publicKey), voteB: P.votePda(NAT, o.tree, o.vb.publicKey),
        validatorA: P.validatorPda(NAT, o.va.publicKey), validatorB: P.validatorPda(NAT, o.vb.publicKey),
        userStats: P.userStatsPda(NAT, o.planter ?? o.holder.publicKey), collection: treeCollection.publicKey,
        nftAsset: asset.publicKey, mplCoreProgram: MPL_CORE,
      })
      .preInstructions([cu()])
      .signers([o.holder, o.attestorKp ?? attestor, asset]).rpc()
  }

  it("requires an active Clan Identity membership of the registering account", async () => {
    T2 = submit({ wallet: wB, hash: hB })
    await T2.send()
    await review(V1, T2.tree, wB.publicKey)
    await review(V2, T2.tree, wB.publicKey)
    await expectFail(mintCert({ tree: T2.tree, holder: wB, hash: hB, membership: null, va: V1, vb: V2 }), "ClanMembershipRequired")
    await expectFail(mintCert({ tree: T2.tree, holder: wB, hash: hB, membership: terraMembership(), va: V1, vb: V2 }), "ClanMembershipRequired")
  })

  const terraMembership = () => P.membershipPda(CLAN, hA, TERRA)
  const sylvaMembership = () => P.membershipPda(CLAN, hA, SYLVA)

  it("rejects certificates whose approver has since been revoked", async () => {
    T3 = submit({ wallet: wA1, hash: hA })
    await T3.send()
    await review(V1, T3.tree, wA1.publicKey)
    await review(V3, T3.tree, wA1.publicKey)
    await revoke(V3)
    await expectFail(mintCert({ tree: T3.tree, holder: wA1, hash: hA, membership: terraMembership(), va: V1, vb: V3 }), "ApproverRevoked")
  })

  it("rejects duplicated approvals, wrong identity, missing attestor and revoked clan recognition", async () => {
    await expectFail(mintCert({ tree: T1.tree, holder: wA1, hash: hA, membership: terraMembership(), va: V1, vb: V1 }), "InvalidApprovals")
    await expectFail(mintCert({ tree: T1.tree, holder: wB, hash: hB, membership: terraMembership(), va: V1, vb: V2, planter: wA1.publicKey }), "AccountMismatch")
    await expectFail(mintCert({ tree: T1.tree, holder: wA1, hash: hA, membership: terraMembership(), va: V1, vb: V2, attestorKp: stranger }), "InvalidAttestor")
    // revoke A's Sylva membership and try to use it
    await clan.methods.revokeMembership(1, hashArr(randomHash()))
      .accountsPartial({ moderationAuthority: modAuth.publicKey, config: clanConfig, membership: sylvaMembership(), statusRecord: P.membershipStatusPda(CLAN, sylvaMembership(), 1) })
      .signers([modAuth]).rpc()
    await expectFail(mintCert({ tree: T1.tree, holder: wA1, hash: hA, membership: sylvaMembership(), va: V1, vb: V2 }), "ClanMembershipRevoked")
  })

  const certAsset = Keypair.generate()

  it("mints exactly one transferable certificate with program-derived metadata", async () => {
    await mintCert({ tree: T1.tree, holder: wA1, hash: hA, membership: terraMembership(), va: V1, vb: V2, asset: certAsset })
    const cert = await naturre.account.certificateRecord.fetch(P.certificatePda(NAT, T1.tree))
    expect(cert.certificateNumber.toNumber()).toBe(1)
    expect(cert.status).toEqual({ active: {} })
    expect(cert.asset.toBase58()).toBe(certAsset.publicKey.toBase58())
    expect(cert.approvers.map((a) => a.toBase58()).sort()).toEqual([V1.publicKey.toBase58(), V2.publicKey.toBase58()].sort())
    const t = await naturre.account.treeRecord.fetch(T1.tree)
    expect(t.certificate?.toBase58()).toBe(P.certificatePda(NAT, T1.tree).toBase58())
    const umi = createUmi(connection.rpcEndpoint, "confirmed").use(mplCore())
    const asset = await fetchAsset(umi, umiPk(certAsset.publicKey.toBase58()))
    expect(asset.name).toBe("Naturre Tree Certificate #000001")
    expect(asset.owner).toBe(wA1.publicKey.toBase58())
    const attrs = Object.fromEntries((asset.attributes?.attributeList ?? []).map((a) => [a.key, a.value]))
    expect(attrs.certificate_id).toBe("NTR-CERT-000001")
    expect(attrs.tree_id).toBe(Buffer.from(T1.treeId).toString("hex"))
    await expectFail(mintCert({ tree: T1.tree, holder: wA1, hash: hA, membership: terraMembership(), va: V1, vb: V2 }), "already in use")
  })

  it("certificates transfer freely; the holder follows the asset while issuance facts persist", async () => {
    const umi = createUmi(connection.rpcEndpoint, "confirmed").use(mplCore())
    umi.use(signerIdentity(createSignerFromKeypair(umi, fromWeb3JsKeypair(wA1))))
    await transferV1(umi, { asset: umiPk(certAsset.publicKey.toBase58()), newOwner: umiPk(wB.publicKey.toBase58()), collection: umiPk(treeCollection.publicKey.toBase58()) }).sendAndConfirm(umi)
    const asset = await fetchAsset(umi, umiPk(certAsset.publicKey.toBase58()))
    expect(asset.owner).toBe(wB.publicKey.toBase58())
    const cert = await naturre.account.certificateRecord.fetch(P.certificatePda(NAT, T1.tree))
    expect(cert.initialHolder.toBase58()).toBe(wA1.publicKey.toBase58())
  })

  const setStatus = async (tree: PublicKey, to: any, signer = lifecycleAuth, replacement: PublicKey | null = null, kind: "update" | "revoke" | "restore" = "update") => {
    const certificate = P.certificatePda(NAT, tree)
    const cert = await naturre.account.certificateRecord.fetch(certificate)
    const accts = {
      lifecycleAuthority: signer.publicKey, protocolConfig, certificate, treeRecord: tree,
      statusRecord: P.certStatusPda(NAT, certificate, cert.statusSeq + 1), replacementTree: replacement,
    }
    const reason = 3
    const ref = hashArr(randomHash())
    const b = kind === "update" ? naturre.methods.updateCertificateStatus(to, reason, ref)
      : kind === "revoke" ? naturre.methods.revokeCertificate(reason, ref) : naturre.methods.restoreCertificate(reason, ref)
    return b.accountsPartial(accts).signers([signer]).rpc()
  }
  const statusOf = async (tree: PublicKey) => (await naturre.account.certificateRecord.fetch(P.certificatePda(NAT, tree))).status

  it("lifecycle: authorized transitions only, with history", async () => {
    await expectFail(setStatus(T1.tree, { atRisk: {} }, stranger), "Unauthorized")
    await setStatus(T1.tree, { atRisk: {} })
    await setStatus(T1.tree, { active: {} })
    await setStatus(T1.tree, { deceased: {} })
    await expectFail(setStatus(T1.tree, { active: {} }), "InvalidStatusTransition")
    await expectFail(setStatus(T1.tree, { revoked: {} }), "InvalidStatusTransition")
    await expectFail(setStatus(T1.tree, { replaced: {} }), "InvalidReplacement")
    expect(await statusOf(T1.tree)).toEqual({ deceased: {} })
    const r1 = await naturre.account.certificateStatusRecord.fetch(P.certStatusPda(NAT, P.certificatePda(NAT, T1.tree), 1))
    expect([r1.from, r1.to]).toEqual([{ active: {} }, { atRisk: {} }])
  })

  it("links a replacement tree without rewriting the original record", async () => {
    const T4 = submit({ wallet: wA1, hash: hA, replaces: T1.tree })
    await T4.send()
    await setStatus(T1.tree, { replaced: {} }, lifecycleAuth, T4.tree)
    const orig = await naturre.account.treeRecord.fetch(T1.tree)
    expect(orig.replacedBy?.toBase58()).toBe(T4.tree.toBase58())
    expect(Buffer.from(orig.treeId).equals(Buffer.from(T1.treeId))).toBe(true)
    expect((await naturre.account.treeRecord.fetch(T4.tree)).replaces?.toBase58()).toBe(T1.tree.toBase58())
    expect(await statusOf(T1.tree)).toEqual({ replaced: {} })
    await expectFail(submit({ wallet: wA1, hash: hA, replaces: T1.tree }).send(), "AlreadyReplaced")
  })

  it("pause blocks registration but not revocation/restoration or verifier removal", async () => {
    await naturre.methods.updatePause(true).accountsPartial({ admin: pauseAuth.publicKey, protocolConfig }).signers([pauseAuth]).rpc()
    await expectFail(submit({ wallet: wB, hash: hB }).send(), "ProtocolPaused")
    await setStatus(T1.tree, null, lifecycleAuth, null, "revoke")
    const cert = await naturre.account.certificateRecord.fetch(P.certificatePda(NAT, T1.tree))
    expect(cert.status).toEqual({ revoked: {} })
    expect(cert.statusBeforeRevocation).toEqual({ replaced: {} })
    await setStatus(T1.tree, null, lifecycleAuth, null, "restore")
    expect(await statusOf(T1.tree)).toEqual({ replaced: {} })
    await revoke(V2)
    await naturre.methods.updatePause(false).accountsPartial({ admin: pauseAuth.publicKey, protocolConfig }).signers([pauseAuth]).rpc()
  })

  it("keeps the certificate fee disabled until a policy is approved", async () => {
    await expectFail(
      naturre.methods.setCertificateFeeMode(1).accountsPartial({ feeAuthority: feeAuth.publicKey, protocolConfig }).signers([feeAuth]).rpc(),
      "FeePolicyNotApproved",
    )
  })

  it("role updates require the super admin", async () => {
    await expectFail(
      naturre.methods.setRole({ lifecycle: {} }, stranger.publicKey).accountsPartial({ superAdmin: stranger.publicKey, protocolConfig }).signers([stranger]).rpc(),
      "Unauthorized",
    )
    await naturre.methods.setRole({ lifecycle: {} }, lifecycleAuth.publicKey).accountsPartial({ superAdmin: admin.publicKey, protocolConfig }).rpc()
  })

  it("milestone badges use program-fixed metadata and cannot be double-claimed", async () => {
    const claim = (badge: Keypair) => naturre.methods.claimMilestoneBadge(0)
      .accountsPartial({ user: wA1.publicKey, protocolConfig, userStats: P.userStatsPda(NAT, wA1.publicKey), badgeAsset: badge.publicKey, milestoneCollection: badgeCollection.publicKey, mplCoreProgram: MPL_CORE })
      .signers([wA1, badge]).rpc()
    await claim(Keypair.generate())
    await expectFail(claim(Keypair.generate()), "MilestoneAlreadyClaimed")
  })
})

// ─────────────── Server transaction builders + indexer, end to end ───────────────
describe("Server builders and indexer against localnet", () => {
  const wE = Keypair.generate()
  const hE = randomHash()
  const V4 = Keypair.generate()
  const V5 = Keypair.generate()
  const sp = () => serverPrograms(connection.rpcEndpoint)
  const userSend = async (base64: string, signer: Keypair) => {
    const tx = Transaction.from(Buffer.from(base64, "base64"))
    expect(tx.feePayer!.equals(signer.publicKey)).toBe(true) // user pays, never the attestor
    tx.partialSign(signer)
    const sig = await connection.sendRawTransaction(tx.serialize())
    await connection.confirmTransaction(sig, "confirmed")
    return sig
  }
  let treePda: PublicKey
  let certificatePda: string
  let assetAddress: string
  const sigs: string[] = []

  beforeAll(async () => {
    await fund(connection, [wE, V4, V5])
    for (const [v, h] of [[V4, randomHash()], [V5, randomHash()]] as const) {
      await naturre.methods.approveValidator(hashArr(h), null, null)
        .accountsPartial({ admin: verifierMgr.publicKey, protocolConfig, validator: v.publicKey, validatorProfile: P.validatorPda(NAT, v.publicKey), badgeAsset: null, mplCoreProgram: null })
        .signers([verifierMgr]).rpc()
    }
  })

  it("buildClanMintTx: attestor co-signed, user-signed clan mint lands", async () => {
    const built = await buildClanMintTx(sp(), { wallet: wE.publicKey, attestor, accountHash: hE, categoryId: TERRA, metadataUri: "ipfs://bafyservermint" })
    sigs.push(await userSend(built.transaction, wE))
    const m = await clan.account.membership.fetch(pk(built.membership))
    expect(m.wallet.toBase58()).toBe(wE.publicKey.toBase58())
    await expectFail(buildClanMintTx(sp(), { wallet: wE.publicKey, attestor, accountHash: hE, categoryId: TERRA, metadataUri: "ipfs://x" }), "already holds")
    await expectFail(buildClanMintTx(sp(), { wallet: wE.publicKey, attestor: stranger, accountHash: randomHash(), categoryId: TERRA, metadataUri: "ipfs://x" }), "does not match on-chain attestor")
  })

  it("buildSubmitTreeTx + two hero votes + buildMintCertificateTx issue a certificate", async () => {
    const treeId = randomHash()
    const built = await buildSubmitTreeTx(sp(), {
      planter: wE.publicKey, attestor, treeId, planterAccountHash: hE, evidenceHash: randomHash(), locationCommitment: randomHash(),
      projectType: 1, metadataCid: "bafyservertree", replaces: null,
    })
    sigs.push(await userSend(built.transaction, wE))
    treePda = pk(built.treePda)
    await expectFail(certificatePreflight(sp(), treeId), "has not been verified")
    for (const v of [V4, V5]) {
      sigs.push(await naturre.methods.reviewTree(true, hashArr(randomHash()))
        .accountsPartial({ validator: v.publicKey, protocolConfig, validatorProfile: P.validatorPda(NAT, v.publicKey), treeRecord: treePda, voteRecord: P.votePda(NAT, treePda, v.publicKey), userStats: P.userStatsPda(NAT, wE.publicKey) })
        .signers([v]).rpc({ commitment: "confirmed" }))
    }
    const preflight = await certificatePreflight(sp(), treeId)
    expect(preflight.approvals).toHaveLength(2)
    const asset = Keypair.generate()
    const recent = await connection.getLatestBlockhash("confirmed")
    await expectFail(buildMintCertificateTx(sp(), { holder: wB.publicKey, attestor, accountHash: hB, metadataUri: "ipfs://bafycert", preflight, asset, recent }), "Only the registering account")
    const mint = await buildMintCertificateTx(sp(), { holder: wE.publicKey, attestor, accountHash: hE, metadataUri: "ipfs://bafyservercert", preflight, asset, recent })
    const sig = await userSend(mint.transaction, wE)
    sigs.push(sig)
    certificatePda = mint.certificatePda
    assetAddress = mint.asset
    const cert = await naturre.account.certificateRecord.fetch(pk(certificatePda))
    expect(cert.asset.toBase58()).toBe(assetAddress)
    expect(await verifyLandedTransaction(connection, sig, { programId: NAT, account: pk(certificatePda), signer: wE.publicKey })).toMatchObject({ ok: true })
    expect(await verifyLandedTransaction(connection, sig, { programId: NAT, account: pk(certificatePda), signer: wB.publicKey })).toEqual({ ok: false, reason: "wrong_signer" })
    await expectFail(certificatePreflight(sp(), treeId), "already been issued")
  })

  it("indexer parses the real transactions into the expected events", async () => {
    const sink = new MemorySink()
    const indexer = new NaturreIndexer({
      connection,
      sink,
      commitment: "confirmed",
      parser: new NaturreLogParser([
        { program: "naturre_clan", programId: CLAN, idl: clanIdlJson },
        { program: "naturre", programId: NAT, idl: naturreIdlJson },
      ]),
      programs: [{ program: "naturre_clan", programId: CLAN }, { program: "naturre", programId: NAT }],
    })
    const stats = await indexer.runOnce()
    expect(stats.errors).toBe(0)
    const names = new Set(sink.events.map((e) => e.name))
    for (const n of ["ClanInitialized", "CategoryInitialized", "MembershipRegistered", "BadgeMinted", "MembershipStatusChanged", "ProtocolInitialized", "ValidatorApproved", "TreeSubmitted", "TreeReviewed", "CertificateMinted", "CertificateStatusChanged"]) {
      expect(names.has(n), n).toBe(true)
    }
    const minted = sink.events.find((e) => e.name === "CertificateMinted" && e.data.certificate === certificatePda)!
    expect(minted.data.asset).toBe(assetAddress)
    expect(minted.data.holder).toBe(wE.publicKey.toBase58())
    expect(minted.data.approvers).toHaveLength(2)
    // Second pass resumes from checkpoints: nothing new.
    expect((await indexer.runOnce()).events).toBe(0)
  })

  it("ownership tracking reads the current Core asset owner from chain", async () => {
    const sink = new MemorySink()
    sink.owners.set(assetAddress, "unknown")
    const changes = await trackOwnership(connection, sink, await connection.getSlot(), "confirmed")
    expect(changes).toBe(1)
    expect(sink.owners.get(assetAddress)).toBe(wE.publicKey.toBase58())
  })
})
