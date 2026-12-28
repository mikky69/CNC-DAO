"use client"

/** Browser-side Solana helpers. Signing happens only in the user's wallet; no private key touches this code. */
import { Connection, PublicKey, SystemInstruction, SystemProgram, Transaction } from "@solana/web3.js"
import { MEMO_PROGRAM_ID, MPL_CORE_PROGRAM_ID } from "./config"

export type SignerWallet = { publicKey: PublicKey; signTransaction: <T extends Transaction>(tx: T) => Promise<T> }

/** The first instruction must be a transfer of exactly this amount from this wallet, followed by one instruction to `program`. */
function assertPayment(tx: Transaction, from: PublicKey, lamports: number, program: PublicKey, to?: string) {
  const [payment, second, ...extra] = tx.instructions
  const transfer =
    payment?.programId.equals(SystemProgram.programId) && SystemInstruction.decodeInstructionType(payment) === "Transfer"
      ? SystemInstruction.decodeTransfer(payment)
      : null
  const ok =
    transfer?.fromPubkey.equals(from) &&
    Number(transfer.lamports) === lamports &&
    (!to || transfer.toPubkey.toBase58() === to) &&
    second?.programId.equals(program) &&
    extra.length === 0
  if (!ok) throw new Error("This transaction does not match what you were shown, so it was not signed")
}

export const assertMintMatchesQuote = (tx: Transaction, wallet: PublicKey, feeLamports: number) => assertPayment(tx, wallet, feeLamports, MPL_CORE_PROGRAM_ID)

export const assertRefundMatches = (tx: Transaction, treasury: PublicKey, to: string, lamports: number) => assertPayment(tx, treasury, lamports, MEMO_PROGRAM_ID, to)

/** `resend` repeats the same signed transaction. Networks drop some; the same one can only ever land once. */
async function signAndSend(connection: Connection, wallet: SignerWallet, tx: Transaction) {
  const raw = (await wallet.signTransaction(tx)).serialize()
  const signature = await connection.sendRawTransaction(raw, { preflightCommitment: "confirmed" })
  return { signature, resend: () => connection.sendRawTransaction(raw, { skipPreflight: true }).then(() => {}, () => {}) }
}

/** Adds the wallet signature to a server-built mint and submits it. */
export async function signAndSendMint(connection: Connection, wallet: SignerWallet, base64: string, feeLamports: number) {
  const tx = Transaction.from(Buffer.from(base64, "base64"))
  assertMintMatchesQuote(tx, wallet.publicKey, feeLamports)
  return signAndSend(connection, wallet, tx)
}

export type PreparedRefund = { transaction: string; treasury: string; to: string; lamports: number }

/** The treasury wallet signs and submits a refund. */
export async function signAndSendRefund(connection: Connection, wallet: SignerWallet, r: PreparedRefund) {
  const tx = Transaction.from(Buffer.from(r.transaction, "base64"))
  assertRefundMatches(tx, wallet.publicKey, r.to, r.lamports)
  return signAndSend(connection, wallet, tx)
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
