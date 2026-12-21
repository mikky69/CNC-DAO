import "./guard"
import { AnchorProvider, Program } from "@coral-xyz/anchor"
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js"
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token"
import clanIdl from "../solana/idl/naturre_clan.json"
import naturreIdl from "../solana/idl/naturre.json"
import type { NaturreClan } from "../solana/idl/naturre_clan"
import type { Naturre } from "../solana/idl/naturre"
import * as P from "../solana/pdas"
import { MPL_CORE_PROGRAM_ID, getClanProgramId, getNaturreProgramId } from "../solana/config"

/**
 * Server-side transaction builders.
 *
 * Pattern for every user action: the server validates the request, builds the
 * transaction with the USER's wallet as fee payer, partially signs as the
 * Naturre attestor (and any fresh asset keypair), and returns it. The user's
 * wallet adds the final signature and submits. The server never holds user
 * keys and the attestor never pays fees or moves funds.
 */

export class ChainRuleError extends Error {}

/** Read-only provider: a wallet that refuses to sign. */
function readOnlyWallet(pk: PublicKey) {
  return {
    publicKey: pk,
    signTransaction: async () => { throw new Error("read-only") },
    signAllTransactions: async () => { throw new Error("read-only") },
  } as any
}

export function programs(rpcUrl: string) {
  const connection = new Connection(rpcUrl, "confirmed")
  const provider = new AnchorProvider(connection, readOnlyWallet(PublicKey.default), { commitment: "confirmed" })
  const clanIdlWithAddress = { ...(clanIdl as any), address: getClanProgramId().toBase58() }
  const naturreIdlWithAddress = { ...(naturreIdl as any), address: getNaturreProgramId().toBase58() }
  const clan = new Program<NaturreClan>(clanIdlWithAddress as NaturreClan, provider)
  const naturre = new Program<Naturre>(naturreIdlWithAddress as Naturre, provider)
  return { connection, clan, naturre }
}
export type Programs = ReturnType<typeof programs>

const cu = (units = 400_000) => ComputeBudgetProgram.setComputeUnitLimit({ units })
const arr = (u: Uint8Array) => Array.from(u)

export type BuiltTx = { transaction: string; lastValidBlockHeight: number; blockhash: string }

async function finalize(
  connection: Connection,
  feePayer: PublicKey,
  ixs: TransactionInstruction[],
  partialSigners: Keypair[],
  recent?: { blockhash: string; lastValidBlockHeight: number },
): Promise<BuiltTx> {
  const { blockhash, lastValidBlockHeight } = recent ?? (await connection.getLatestBlockhash("confirmed"))
  const tx = new Transaction({ feePayer, blockhash, lastValidBlockHeight }).add(...ixs)
  tx.partialSign(...partialSigners)
  return {
    transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: true }).toString("base64"),
    lastValidBlockHeight,
    blockhash,
  }
}

// ─── Clan Identity ──────────────────────────────────────

export async function buildClanMintTx(
  p: Programs,
  o: { wallet: PublicKey; attestor: Keypair; accountHash: Uint8Array; categoryId: number; metadataUri: string; priceUpdate?: PublicKey | null },
) {
  const configPda = P.clanConfigPda(p.clan.programId)
  const config = await p.clan.account.clanConfig.fetch(configPda)
  if (config.isPaused) throw new ChainRuleError("Clan minting is paused")
  if (!config.attestor.equals(o.attestor.publicKey)) throw new ChainRuleError("Server attestor does not match on-chain attestor")
  const categoryPda = P.clanCategoryPda(p.clan.programId, o.categoryId)
  const category = await p.clan.account.clanCategory.fetch(categoryPda)
  if (!category.enabled) throw new ChainRuleError("This clan is not open for minting")
  if (category.minted >= category.maxSupply) throw new ChainRuleError("This clan is fully minted")
  if (config.totalMinted >= config.maxTotalSupply) throw new ChainRuleError("All Clan Identities have been minted")

  const membership = P.membershipPda(p.clan.programId, o.accountHash, o.categoryId)
  if (await p.connection.getAccountInfo(membership)) throw new ChainRuleError("This account already holds this Clan Identity")
  const badgeMint = P.badgeMintPda(p.clan.programId, membership)
  const badgeTokenAccount = getAssociatedTokenAddressSync(badgeMint, o.wallet, false, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID)

  const feeEnabled = !("disabled" in (config.fee.mode as any))
  if (feeEnabled && !o.priceUpdate) throw new ChainRuleError("Fee is enabled but no price account is configured (PYTH_SOL_USD_PRICE_ACCOUNT)")

  const ix = await p.clan.methods
    .mintClanBadge({ accountHash: arr(o.accountHash), categoryId: o.categoryId, metadataUri: o.metadataUri })
    .accountsPartial({
      wallet: o.wallet,
      attestor: o.attestor.publicKey,
      config: configPda,
      category: categoryPda,
      membership,
      badgeMint,
      badgeTokenAccount,
      priceUpdate: feeEnabled ? o.priceUpdate! : null,
      treasury: feeEnabled ? config.fee.treasury : null,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction()
  const built = await finalize(p.connection, o.wallet, [cu(), ix], [o.attestor])
  return { ...built, membership: membership.toBase58(), badgeMint: badgeMint.toBase58() }
}

/** First recognised (active/restored) on-chain membership for an account hash. */
export async function findRecognisedMembership(p: Programs, accountHash: Uint8Array): Promise<PublicKey | null> {
  const categories = await p.clan.account.clanCategory.all()
  for (const c of categories) {
    const pda = P.membershipPda(p.clan.programId, accountHash, c.account.categoryId)
    const m = await p.clan.account.membership.fetchNullable(pda)
    if (m && !("revoked" in (m.status as any))) return pda
  }
  return null
}

// ─── Trees ──────────────────────────────────────────────

export async function buildSubmitTreeTx(
  p: Programs,
  o: {
    planter: PublicKey
    attestor: Keypair
    treeId: Uint8Array
    planterAccountHash: Uint8Array
    evidenceHash: Uint8Array
    locationCommitment: Uint8Array
    projectType: number
    metadataCid: string
    replaces: PublicKey | null
  },
) {
  const configPda = P.protocolConfigPda(p.naturre.programId)
  const config = await p.naturre.account.protocolConfig.fetch(configPda)
  if (config.isPaused) throw new ChainRuleError("Tree registration is paused")
  if (!config.attestor.equals(o.attestor.publicKey)) throw new ChainRuleError("Server attestor does not match on-chain attestor")
  const treeRecord = P.treePda(p.naturre.programId, o.treeId)
  if (await p.connection.getAccountInfo(treeRecord)) throw new ChainRuleError("Tree is already registered")
  const evidenceRecord = P.evidencePda(p.naturre.programId, o.evidenceHash)
  if (await p.connection.getAccountInfo(evidenceRecord)) throw new ChainRuleError("This evidence has already been used for another tree")

  const ix = await p.naturre.methods
    .submitTree({
      treeId: arr(o.treeId),
      planterAccountHash: arr(o.planterAccountHash),
      evidenceHash: arr(o.evidenceHash),
      locationCommitment: arr(o.locationCommitment),
      projectType: o.projectType,
      metadataCid: o.metadataCid,
      replaces: o.replaces,
    })
    .accountsPartial({
      planter: o.planter,
      attestor: o.attestor.publicKey,
      protocolConfig: configPda,
      treeRecord,
      evidenceRecord,
      userStats: P.userStatsPda(p.naturre.programId, o.planter),
      originalTree: o.replaces,
    })
    .instruction()
  const built = await finalize(p.connection, o.planter, [ix], [o.attestor])
  return { ...built, treePda: treeRecord.toBase58() }
}

// ─── Certificates ───────────────────────────────────────

export async function certificatePreflight(p: Programs, treeId: Uint8Array) {
  const configPda = P.protocolConfigPda(p.naturre.programId)
  const config = await p.naturre.account.protocolConfig.fetch(configPda)
  if (config.isPaused) throw new ChainRuleError("Certificate issuance is paused")
  if (!config.treeCollection || config.treeCollection.equals(PublicKey.default)) throw new ChainRuleError("Tree collection is not initialised")
  const treePda = P.treePda(p.naturre.programId, treeId)
  const tree = await p.naturre.account.treeRecord.fetchNullable(treePda)
  if (!tree) throw new ChainRuleError("Tree is not registered on-chain")
  if (!("verified" in (tree.status as any))) throw new ChainRuleError("Tree has not been verified by two Nature Heroes")
  if (tree.certificate) throw new ChainRuleError("A certificate has already been issued for this tree")

  // Approving votes whose validators are still active, with distinct identities.
  const votes = await p.naturre.account.voteRecord.all([{ memcmp: { offset: 8, bytes: treePda.toBase58() } }])
  const approvals: { validator: PublicKey; vote: PublicKey; identity: string }[] = []
  for (const v of votes) {
    if (!v.account.approved) continue
    const profile = await p.naturre.account.validatorProfile.fetchNullable(P.validatorPda(p.naturre.programId, v.account.validator))
    if (!profile?.isActive) continue
    const identity = Buffer.from(v.account.validatorAccountHash).toString("hex")
    if (approvals.some((a) => a.identity === identity)) continue
    approvals.push({ validator: v.account.validator, vote: v.publicKey, identity })
  }
  if (approvals.length < 2) throw new ChainRuleError("Fewer than two active Nature Hero approvals remain for this tree")
  return { config, configPda, tree, treePda, approvals: approvals.slice(0, 2) }
}

export async function buildMintCertificateTx(
  p: Programs,
  o: {
    holder: PublicKey
    attestor: Keypair
    accountHash: Uint8Array
    metadataUri: string
    preflight: Awaited<ReturnType<typeof certificatePreflight>>
    asset: Keypair
    recent: { blockhash: string; lastValidBlockHeight: number }
  },
) {
  const { config, configPda, tree, treePda, approvals } = o.preflight
  if (!config.attestor.equals(o.attestor.publicKey)) throw new ChainRuleError("Server attestor does not match on-chain attestor")
  if (Buffer.compare(Buffer.from(tree.planterAccountHash), Buffer.from(o.accountHash)) !== 0) {
    throw new ChainRuleError("Only the registering account can receive this certificate")
  }
  const clanMembership = config.requireClanMembership ? await findRecognisedMembership(p, o.accountHash) : null
  if (config.requireClanMembership && !clanMembership) throw new ChainRuleError("An active Clan Identity is required before a certificate can be issued")
  const [a, b] = approvals
  const ix = await p.naturre.methods
    .mintCertificate({ accountHash: arr(o.accountHash), metadataUri: o.metadataUri })
    .accountsPartial({
      holder: o.holder,
      attestor: o.attestor.publicKey,
      protocolConfig: configPda,
      treeRecord: treePda,
      certificate: P.certificatePda(p.naturre.programId, treePda),
      clanMembership,
      voteA: a.vote,
      voteB: b.vote,
      validatorA: P.validatorPda(p.naturre.programId, a.validator),
      validatorB: P.validatorPda(p.naturre.programId, b.validator),
      userStats: P.userStatsPda(p.naturre.programId, tree.planter),
      collection: config.treeCollection!,
      nftAsset: o.asset.publicKey,
      mplCoreProgram: MPL_CORE_PROGRAM_ID,
    })
    .instruction()
  const built = await finalize(p.connection, o.holder, [cu(), ix], [o.attestor, o.asset], o.recent)
  return { ...built, certificatePda: P.certificatePda(p.naturre.programId, treePda).toBase58(), asset: o.asset.publicKey.toBase58() }
}

// ─── Confirmation (server-side verification, never trusting the client) ───

export async function verifyLandedTransaction(
  connection: Connection,
  signature: string,
  expect: { programId: PublicKey; account: PublicKey; signer: PublicKey },
): Promise<{ ok: true; slot: number } | { ok: false; reason: string }> {
  const tx = await connection.getTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 })
  if (!tx) return { ok: false, reason: "not_found" }
  if (tx.meta?.err) return { ok: false, reason: "failed_on_chain" }
  const keys = tx.transaction.message.getAccountKeys().staticAccountKeys
  if (!keys.some((k) => k.equals(expect.programId))) return { ok: false, reason: "wrong_program" }
  if (!keys.some((k) => k.equals(expect.account))) return { ok: false, reason: "account_not_in_tx" }
  const nSigners = tx.transaction.message.header.numRequiredSignatures
  if (!keys.slice(0, nSigners).some((k) => k.equals(expect.signer))) return { ok: false, reason: "wrong_signer" }
  const info = await connection.getAccountInfo(expect.account, "confirmed")
  if (!info || !info.owner.equals(expect.programId)) return { ok: false, reason: "account_missing" }
  return { ok: true, slot: tx.slot }
}
