import "./guard"
import type { ConvexHttpClient } from "convex/browser"
import { api } from "../../convex/_generated/api"
import { HttpError } from "./context"
import { buildRefundTx } from "./core"
import type { ServerEnv } from "./env"
import { mintChain, settleRefund } from "./mint"

/**
 * Mint fee refunds. A failed mint never takes the fee, so a refund only ever
 * returns the fee of a confirmed mint, to the wallet that paid it.
 *
 * The server does not hold the treasury key: the treasury wallet signs each
 * refund. The mint authority signs first as fee payer, which fixes the
 * transaction's signature before anyone sees it. That signature is stored, and
 * a new transaction is built only once the stored one can no longer land, so
 * one mint can never be refunded twice.
 */
export async function prepareRefund(env: ServerEnv, c: ConvexHttpClient, sessionToken: string, asset: string, reasonCode: number, caseRef: string) {
  const chain = mintChain(env)
  const auth = { serverSecret: env.serverSecret, sessionToken, asset }
  const target = await c.query(api.refunds.target, auth)
  if (target.previous) {
    const state = target.previous.status === "paid" ? "paid" : await settleRefund(env, c, chain, { asset, ...target.previous })
    if (state === "paid") throw new HttpError(409, "This fee has already been refunded")
    if (state === "open") throw new HttpError(409, "A refund for this fee is still open. Try again in about two minutes.")
  }
  const recent = await chain.connection.getLatestBlockhash("confirmed")
  const { transaction, signature } = buildRefundTx(chain, { asset, treasury: target.treasury, to: target.to, lamports: target.lamports, recent })
  const { value } = await chain.connection.simulateTransaction(transaction)
  if (value.err) {
    console.error("[refund] simulation failed", JSON.stringify(value.err), value.logs)
    throw new HttpError(402, "This refund would fail. Check that the treasury wallet holds enough SOL.")
  }
  await c.mutation(api.refunds.open, {
    ...auth, reasonCode, caseRef, signature, lastValidBlockHeight: recent.lastValidBlockHeight, previousSignature: target.previous?.signature ?? null,
  })
  return {
    transaction: transaction.serialize({ requireAllSignatures: false }).toString("base64"),
    treasury: target.treasury, to: target.to, lamports: target.lamports,
  }
}

export async function confirmRefund(env: ServerEnv, c: ConvexHttpClient, sessionToken: string, asset: string) {
  const { previous } = await c.query(api.refunds.target, { serverSecret: env.serverSecret, sessionToken, asset })
  if (!previous) throw new HttpError(404, "No refund has been started for this NFT")
  return { status: previous.status === "paid" ? "paid" : await settleRefund(env, c, mintChain(env), { asset, ...previous }) }
}
