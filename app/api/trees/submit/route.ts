import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { HttpError, convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { evidenceHash } from "@/lib/solana/identifiers"

export const runtime = "nodejs"

/** Locks a tree's evidence and sends it to the Nature Hero queue. Nothing is published yet: no IPFS, no transaction, no fee. */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env, { wallet: true })
  const body = await jsonBody<{ treeId: string; replacesTreeId?: string }>(req)
  const treeId = body.treeId as Id<"trees">
  const c = convex(env)
  const tree = await c.query(api.server.getTreeForSubmission, { serverSecret: env.serverSecret, userId: user.userId, treeId })
  if (!tree) throw new HttpError(404, "Tree not found")
  if (tree.registrationStatus === "submitted") throw new HttpError(409, "This tree is already submitted")
  if (!tree.treeIdBytesHex || !tree.locationCommitmentHex) throw new HttpError(409, "This is an older tree record. Please register the tree again.")
  if (tree.evidence.length === 0) throw new HttpError(409, "Attach at least one evidence photo first")

  await c.mutation(api.server.submitTree, {
    serverSecret: env.serverSecret, userId: user.userId, treeId,
    evidenceHashHex: Buffer.from(evidenceHash(tree.evidence)).toString("hex"),
    replacesTreeId: (body.replacesTreeId || undefined) as Id<"trees"> | undefined,
  })
  return { status: "submitted" }
})
