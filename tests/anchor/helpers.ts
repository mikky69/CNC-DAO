import * as anchor from "@coral-xyz/anchor"
import { BN, Program } from "@coral-xyz/anchor"
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js"
import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token"
import { randomBytes } from "node:crypto"
import { expect } from "vitest"
import { NaturreClan } from "../../lib/solana/idl/naturre_clan"
import { Naturre } from "../../lib/solana/idl/naturre"
import clanIdl from "../../lib/solana/idl/naturre_clan.json"
import naturreIdl from "../../lib/solana/idl/naturre.json"
import * as P from "../../lib/solana/pdas"

export { BN, P }
export const MPL_CORE = new PublicKey("CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d")

export function setup() {
  const env = anchor.AnchorProvider.env()
  // Confirm at "confirmed" so cross-client reads (UMI/spl-token) observe the same state.
  const provider = new anchor.AnchorProvider(env.connection, env.wallet, { commitment: "confirmed", preflightCommitment: "confirmed" })
  anchor.setProvider(provider)
  const clan = new Program<NaturreClan>(clanIdl as unknown as NaturreClan, provider)
  const naturre = new Program<Naturre>(naturreIdl as unknown as Naturre, provider)
  const admin = (provider.wallet as anchor.Wallet).payer
  return { provider, connection: provider.connection, clan, naturre, admin }
}

export const randomHash = () => Uint8Array.from(randomBytes(32))
export const hashArr = (u: Uint8Array) => Array.from(u)

export async function airdrop(connection: Connection, to: PublicKey, sol = 5) {
  const sig = await connection.requestAirdrop(to, sol * LAMPORTS_PER_SOL)
  const bh = await connection.getLatestBlockhash()
  await connection.confirmTransaction({ signature: sig, ...bh }, "confirmed")
}

export async function fund(connection: Connection, keys: Keypair[], sol = 5) {
  for (const k of keys) await airdrop(connection, k.publicKey, sol)
}

/** Flattens Anchor/web3 errors (incl. simulation logs) into one searchable string. */
export function errText(e: any): string {
  const parts = [e?.message, e?.error?.errorCode?.code, e?.error?.errorMessage, ...(e?.logs ?? []), ...(e?.transactionLogs ?? [])]
  try { parts.push(JSON.stringify(e?.transactionMessage ?? "")) } catch { /* ignore */ }
  return parts.filter(Boolean).join(" | ")
}

export async function expectFail(p: Promise<unknown>, ...needles: string[]) {
  let err: any = null
  try { await p } catch (e) { err = e }
  expect(err, `expected failure containing ${needles.join(" or ")}`).not.toBeNull()
  const text = errText(err)
  if (needles.length) {
    const ok = needles.some((n) => text.includes(n))
    if (!ok) throw new Error(`Expected one of [${needles.join(", ")}] in error, got: ${text.slice(0, 1500)}`)
  }
  return text
}

export const cu = (units = 400_000) => ComputeBudgetProgram.setComputeUnitLimit({ units })

export function badgeAccounts(clanProgramId: PublicKey, wallet: PublicKey, accountHash: Uint8Array, categoryId: number) {
  const membership = P.membershipPda(clanProgramId, accountHash, categoryId)
  const badgeMint = P.badgeMintPda(clanProgramId, membership)
  const badgeTokenAccount = getAssociatedTokenAddressSync(badgeMint, wallet, false, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID)
  return { membership, badgeMint, badgeTokenAccount }
}

export async function mintBadge(
  clan: Program<NaturreClan>,
  opts: {
    wallet: Keypair
    attestor: Keypair
    accountHash: Uint8Array
    categoryId: number
    uri?: string
    priceUpdate?: PublicKey | null
    treasury?: PublicKey | null
  },
) {
  const { membership, badgeMint, badgeTokenAccount } = badgeAccounts(clan.programId, opts.wallet.publicKey, opts.accountHash, opts.categoryId)
  const sig = await clan.methods
    .mintClanBadge({
      accountHash: hashArr(opts.accountHash),
      categoryId: opts.categoryId,
      metadataUri: opts.uri ?? `ipfs://bafytest${Buffer.from(opts.accountHash).toString("hex").slice(0, 16)}c${opts.categoryId}`,
    })
    .accountsPartial({
      wallet: opts.wallet.publicKey,
      attestor: opts.attestor.publicKey,
      config: P.clanConfigPda(clan.programId),
      category: P.clanCategoryPda(clan.programId, opts.categoryId),
      membership,
      badgeMint,
      badgeTokenAccount,
      priceUpdate: opts.priceUpdate ?? null,
      treasury: opts.treasury ?? null,
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .preInstructions([cu()])
    .signers([opts.wallet, opts.attestor])
    .rpc({ commitment: "confirmed" })
  return { sig, membership, badgeMint, badgeTokenAccount }
}

export async function sendTx(connection: Connection, ixs: anchor.web3.TransactionInstruction[], signers: Keypair[]) {
  const tx = new Transaction().add(...ixs)
  return anchor.web3.sendAndConfirmTransaction(connection, tx, signers, { commitment: "confirmed" })
}
