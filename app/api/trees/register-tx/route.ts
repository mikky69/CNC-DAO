import { PublicKey } from "@solana/web3.js"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { HttpError, convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { loadAttestor } from "@/lib/server/identity"
import { ipfsProvider, IpfsDisabledError } from "@/lib/server/ipfs"
import { buildTreePublicMetadata } from "@/lib/server/metadata"
import { buildSubmitTreeTx, programs } from "@/lib/server/solana"
import { evidenceHash } from "@/lib/solana/identifiers"
import { fromHex, toHex } from "@/lib/solana/pdas"

export const runtime = "nodejs"

const PROJECT_TYPE_TREE_PLANTING = 1

/** Publishes the public tree record to IPFS and builds the attestor-co-signed submit_tree transaction. */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env, { wallet: true })
  const { treeId, replacesTreePda } = await jsonBody<{ treeId: string; replacesTreePda?: string }>(req)
  const c = convex(env)
  const tree = await c.query(api.server.getTreeForChain, { serverSecret: env.serverSecret, userId: user.userId, treeId: treeId as Id<"trees"> })
  if (!tree) throw new HttpError(404, "Tree not found")
  if (tree.registrationStatus === "registered") throw new HttpError(409, "Tree is already registered on-chain")
  if (!tree.treeIdBytesHex || !tree.locationCommitmentHex) throw new HttpError(409, "Tree record predates on-chain registration; re-register it")
  if (tree.evidence.length === 0) throw new HttpError(409, "Attach at least one evidence photo first")

  const ipfs = ipfsProvider(env)
  if (!ipfs.enabled) throw new IpfsDisabledError()
  const evidence = evidenceHash(tree.evidence.map((e) => e.sha256))
  const evidenceHex = toHex(evidence)
  const meta = await ipfs.uploadJson(
    buildTreePublicMetadata({
      treeIdHex: tree.treeIdBytesHex,
      name: tree.name,
      species: tree.species,
      region: tree.location,
      coarseLat: Math.round(tree.lat * 10) / 10,
      coarseLng: Math.round(tree.lng * 10) / 10,
      plantingDate: tree.plantingDate,
      community: tree.community,
      projectType: PROJECT_TYPE_TREE_PLANTING,
      evidenceHashHex: evidenceHex,
      locationCommitmentHex: tree.locationCommitmentHex,
    }),
    `naturre-tree-${tree.treeIdBytesHex.slice(0, 16)}`,
  )
  await c.mutation(api.server.recordIpfsUpload, { serverSecret: env.serverSecret, cid: meta.cid, kind: "tree_metadata", sha256: meta.sha256, size: meta.size, provider: meta.provider, pinStatus: "pinned", refType: "tree", refId: treeId })

  const planter = new PublicKey(user.wallet!)
  const built = await buildSubmitTreeTx(programs(env.rpcUrl), {
    planter,
    attestor: loadAttestor(env.attestorSecretKey),
    treeId: fromHex(tree.treeIdBytesHex),
    planterAccountHash: user.accountHash,
    evidenceHash: evidence,
    locationCommitment: fromHex(tree.locationCommitmentHex),
    projectType: PROJECT_TYPE_TREE_PLANTING,
    metadataCid: meta.cid,
    replaces: replacesTreePda ? new PublicKey(replacesTreePda) : null,
  })
  await c.mutation(api.server.markTreeRegistrationBuilt, {
    serverSecret: env.serverSecret,
    treeId: treeId as Id<"trees">,
    metadataCid: meta.cid,
    evidenceHashHex: evidenceHex,
    treePda: built.treePda,
    replacesTreePda,
  })
  const mintRecordId = await c.mutation(api.server.createMintRecord, {
    serverSecret: env.serverSecret,
    kind: "tree_registration",
    userId: user.userId,
    refId: treeId,
    wallet: user.wallet!,
    expectedAccount: built.treePda,
    lastValidBlockHeight: built.lastValidBlockHeight,
  })
  return { mintRecordId, transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, treePda: built.treePda }
})
