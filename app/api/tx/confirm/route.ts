import { PublicKey } from "@solana/web3.js"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { HttpError, convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { programs, verifyLandedTransaction } from "@/lib/server/solana"
import { getClanProgramId, getNaturreProgramId } from "@/lib/solana/config"

export const runtime = "nodejs"

/**
 * Client reports a submitted signature. The server verifies it on-chain
 * (landed, succeeded, touched the expected account, signed by the linked
 * wallet) before marking it confirmed. Convex certificate/membership rows are
 * still written only by the indexer from programme events.
 */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env, { wallet: true })
  const { mintRecordId, signature } = await jsonBody<{ mintRecordId: string; signature: string }>(req)
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature ?? "")) throw new HttpError(400, "Invalid signature")
  const c = convex(env)
  const rec = await c.query(api.server.getMintRecord, { serverSecret: env.serverSecret, mintRecordId: mintRecordId as Id<"mintRecords"> })
  if (!rec || rec.userId !== user.userId) throw new HttpError(404, "Mint record not found")
  if (rec.status === "confirmed") return { status: "confirmed" }

  const p = programs(env.rpcUrl)
  const programId = rec.kind === "clan" ? getClanProgramId() : getNaturreProgramId()
  const result = await verifyLandedTransaction(p.connection, signature, {
    programId,
    account: new PublicKey(rec.expectedAccount),
    signer: new PublicKey(rec.wallet),
  })
  if (!result.ok) {
    if (result.reason === "not_found") {
      await c.mutation(api.server.updateMintRecord, { serverSecret: env.serverSecret, mintRecordId: rec._id, status: "submitted", txSignature: signature })
      return { status: "submitted" }
    }
    await c.mutation(api.server.updateMintRecord, { serverSecret: env.serverSecret, mintRecordId: rec._id, status: "failed", txSignature: signature, error: result.reason })
    return { status: "failed", reason: result.reason }
  }

  if (rec.kind === "certificate" && rec.reservedNumber) {
    const cert = await p.naturre.account.certificateRecord.fetch(new PublicKey(rec.expectedAccount))
    if (Number(cert.certificateNumber.toString()) !== rec.reservedNumber) {
      await c.mutation(api.server.serverAudit, {
        serverSecret: env.serverSecret,
        actorUserId: user.userId,
        actor: "server",
        action: "certificate.number_mismatch",
        targetType: "certificate",
        targetId: rec.expectedAccount,
        details: `reserved=${rec.reservedNumber} onchain=${cert.certificateNumber.toString()}`,
        txSignature: signature,
      })
    }
  }
  await c.mutation(api.server.updateMintRecord, { serverSecret: env.serverSecret, mintRecordId: rec._id, status: "confirmed", txSignature: signature })
  return { status: "confirmed", slot: result.slot }
})
