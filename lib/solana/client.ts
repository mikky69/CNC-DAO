"use client"

/**
 * Browser-side Solana helpers. All signing happens in the user's wallet
 * (wallet adapter); no private key ever touches this code.
 */
import { useMemo } from "react"
import { AnchorProvider, Program, type Wallet } from "@coral-xyz/anchor"
import { useAnchorWallet, useConnection } from "@solana/wallet-adapter-react"
import { Connection, PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js"
import { sha256 } from "@noble/hashes/sha256"
import clanIdl from "./idl/naturre_clan.json"
import naturreIdl from "./idl/naturre.json"
import type { NaturreClan } from "./idl/naturre_clan"
import type { Naturre } from "./idl/naturre"
import * as P from "./pdas"
import { getClanProgramId, getNaturreProgramId } from "./config"

export function makePrograms(connection: Connection, wallet: Wallet) {
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" })
  const clan = new Program<NaturreClan>({ ...(clanIdl as any), address: getClanProgramId().toBase58() } as NaturreClan, provider)
  const naturre = new Program<Naturre>({ ...(naturreIdl as any), address: getNaturreProgramId().toBase58() } as Naturre, provider)
  return { provider, clan, naturre }
}

/** Anchor programs bound to the connected wallet (null until a wallet is connected). */
export function useNaturrePrograms() {
  const { connection } = useConnection()
  const wallet = useAnchorWallet()
  return useMemo(() => (wallet ? makePrograms(connection, wallet as Wallet) : null), [connection, wallet])
}

type SignerWallet = { publicKey: PublicKey; signTransaction: <T extends Transaction>(tx: T) => Promise<T> }

/** Adds the wallet signature to a server-built, attestor-co-signed transaction and submits it. */
export async function signAndSendServerTx(connection: Connection, wallet: SignerWallet, base64: string, lastValidBlockHeight: number) {
  const tx = Transaction.from(Buffer.from(base64, "base64"))
  if (!tx.feePayer?.equals(wallet.publicKey)) throw new Error("Transaction fee payer is not your connected wallet")
  const signed = await wallet.signTransaction(tx)
  const signature = await connection.sendRawTransaction(signed.serialize(), { preflightCommitment: "confirmed" })
  await connection.confirmTransaction({ signature, blockhash: tx.recentBlockhash!, lastValidBlockHeight }, "confirmed")
  return signature
}

export async function sendWalletIxs(connection: Connection, wallet: SignerWallet, ixs: TransactionInstruction[]) {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed")
  const tx = new Transaction({ feePayer: wallet.publicKey, blockhash, lastValidBlockHeight }).add(...ixs)
  const signed = await wallet.signTransaction(tx)
  const signature = await connection.sendRawTransaction(signed.serialize(), { preflightCommitment: "confirmed" })
  await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed")
  return signature
}

/** Calls a Naturre API route with the session token as a bearer credential. */
export async function naturreApi<T>(path: string, sessionToken: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${sessionToken}` },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(json.error ?? `Request failed (${res.status})`), { code: json.code, status: res.status })
  return json as T
}

/** sha256 of the reviewer's field notes, committed on-chain (notes stay off-chain). */
export function fieldEvidenceHash(treePda: string, notes: string): number[] {
  return Array.from(sha256(new TextEncoder().encode(`naturre:field:v1:${treePda}:${notes}`)))
}

/** Nature Hero vote, signed by the hero's own wallet. Quorum is enforced on-chain. */
export async function reviewTreeIx(naturre: Program<Naturre>, validator: PublicKey, treePda: PublicKey, approve: boolean, notes: string) {
  const tree = await naturre.account.treeRecord.fetch(treePda)
  return naturre.methods
    .reviewTree(approve, fieldEvidenceHash(treePda.toBase58(), notes))
    .accountsPartial({
      validator,
      protocolConfig: P.protocolConfigPda(naturre.programId),
      validatorProfile: P.validatorPda(naturre.programId, validator),
      treeRecord: treePda,
      voteRecord: P.votePda(naturre.programId, treePda, validator),
      userStats: P.userStatsPda(naturre.programId, tree.planter),
    })
    .instruction()
}

export function caseRef(text: string): number[] {
  return Array.from(sha256(new TextEncoder().encode(`naturre:case:v1:${text}`)))
}

// ─── Admin instructions (signed by the authority's wallet) ───

export async function revokeMembershipIx(clan: Program<NaturreClan>, authority: PublicKey, membership: PublicKey, reasonCode: number, ref: string) {
  const m = await clan.account.membership.fetch(membership)
  return clan.methods
    .revokeMembership(reasonCode, caseRef(ref))
    .accountsPartial({
      moderationAuthority: authority,
      config: P.clanConfigPda(clan.programId),
      membership,
      statusRecord: P.membershipStatusPda(clan.programId, membership, m.statusSeq + 1),
    })
    .instruction()
}

export async function restoreMembershipIx(clan: Program<NaturreClan>, authority: PublicKey, membership: PublicKey, reasonCode: number, ref: string) {
  const m = await clan.account.membership.fetch(membership)
  return clan.methods
    .restoreMembership(reasonCode, caseRef(ref))
    .accountsPartial({
      moderationAuthority: authority,
      config: P.clanConfigPda(clan.programId),
      membership,
      statusRecord: P.membershipStatusPda(clan.programId, membership, m.statusSeq + 1),
    })
    .instruction()
}

export type LifecycleAction = "at_risk" | "active" | "deceased" | "replaced" | "revoke" | "restore"

export async function certificateLifecycleIx(
  naturre: Program<Naturre>,
  authority: PublicKey,
  certificate: PublicKey,
  action: LifecycleAction,
  reasonCode: number,
  ref: string,
  replacementTree?: PublicKey | null,
) {
  const cert = await naturre.account.certificateRecord.fetch(certificate)
  const accounts = {
    lifecycleAuthority: authority,
    protocolConfig: P.protocolConfigPda(naturre.programId),
    certificate,
    treeRecord: cert.tree,
    statusRecord: P.certStatusPda(naturre.programId, certificate, cert.statusSeq + 1),
    replacementTree: replacementTree ?? null,
  }
  const r = caseRef(ref)
  if (action === "revoke") return naturre.methods.revokeCertificate(reasonCode, r).accountsPartial(accounts).instruction()
  if (action === "restore") return naturre.methods.restoreCertificate(reasonCode, r).accountsPartial(accounts).instruction()
  const to = { active: { active: {} }, at_risk: { atRisk: {} }, deceased: { deceased: {} }, replaced: { replaced: {} } }[action]
  return naturre.methods.updateCertificateStatus(to as any, reasonCode, r).accountsPartial(accounts).instruction()
}

export async function approveValidatorIx(naturre: Program<Naturre>, manager: PublicKey, validator: PublicKey, accountHashHex: string) {
  return naturre.methods
    .approveValidator(Array.from(P.fromHex(accountHashHex)), null, null)
    .accountsPartial({
      admin: manager,
      protocolConfig: P.protocolConfigPda(naturre.programId),
      validator,
      validatorProfile: P.validatorPda(naturre.programId, validator),
      badgeAsset: null,
      mplCoreProgram: null,
    })
    .instruction()
}
