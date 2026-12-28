import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { HttpError, convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { mintChain, settleMint } from "@/lib/server/mint"

export const runtime = "nodejs"

/** Called after the wallet submits. The browser's word is not trusted: the result is read from chain. */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env)
  const { mintRecordId, signature } = await jsonBody<{ mintRecordId: string; signature?: string }>(req)
  const c = convex(env)
  const rec = await c.query(api.server.getMintRecord, { serverSecret: env.serverSecret, mintRecordId: mintRecordId as Id<"mintRecords"> })
  if (!rec || rec.userId !== user.userId) throw new HttpError(404, "Mint record not found")
  if (rec.status === "confirmed" || rec.status === "expired") return { status: rec.status }
  if (rec.status === "built" && signature && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) {
    await c.mutation(api.server.updateMintRecord, { serverSecret: env.serverSecret, mintRecordId: rec._id, status: "submitted", txSignature: signature })
  }
  return { status: await settleMint(env, c, mintChain(env), rec) }
})
