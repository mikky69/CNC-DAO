import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { HttpError, convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { ipfsProvider } from "@/lib/server/ipfs"
import { buildTreePublicMetadata } from "@/lib/server/metadata"
import { evidenceHash } from "@/lib/solana/identifiers"

export const runtime = "nodejs"

/** Publishes the public tree record to IPFS and sends the tree to the Nature Hero queue. No transaction, no fee. */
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

  const evidenceHashHex = Buffer.from(evidenceHash(tree.evidence)).toString("hex")
  const meta = await ipfsProvider(env).uploadJson(
    buildTreePublicMetadata({
      treeIdHex: tree.treeIdBytesHex,
      name: tree.name,
      species: tree.species,
      region: tree.location,
      coarseLat: Math.round(tree.lat * 10) / 10,
      coarseLng: Math.round(tree.lng * 10) / 10,
      plantingDate: tree.plantingDate,
      community: tree.community,
      evidenceHashHex,
      locationCommitmentHex: tree.locationCommitmentHex,
    }),
    `naturre-tree-${tree.treeIdBytesHex.slice(0, 16)}`,
  )
  await c.mutation(api.server.recordIpfsUpload, { serverSecret: env.serverSecret, cid: meta.cid, kind: "tree_metadata", sha256: meta.sha256, size: meta.size, provider: meta.provider, pinStatus: "pinned", refType: "tree", refId: treeId })
  await c.mutation(api.server.submitTree, {
    serverSecret: env.serverSecret, userId: user.userId, treeId, metadataCid: meta.cid, evidenceHashHex,
    replacesTreeId: (body.replacesTreeId || undefined) as Id<"trees"> | undefined,
  })
  return { status: "submitted" }
})
