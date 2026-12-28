import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { ipfsProvider } from "@/lib/server/ipfs"
import { buildCertificateMetadata } from "@/lib/server/metadata"
import { prepareMint } from "@/lib/server/mint"

export const runtime = "nodejs"

/** Builds the certificate mint for a tree approved by two active Nature Heroes. */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env, { wallet: true })
  const { treeId } = await jsonBody<{ treeId: string }>(req)
  const c = convex(env)
  const cert = await c.mutation(api.server.prepareCertificate, { serverSecret: env.serverSecret, userId: user.userId, treeId: treeId as Id<"trees"> })
  const metadata = buildCertificateMetadata({ ...cert, imageUri: process.env.CERTIFICATE_IMAGE_URI || null })
  const meta = await ipfsProvider(env).uploadJson(metadata, cert.certificateId)
  await c.mutation(api.server.recordIpfsUpload, { serverSecret: env.serverSecret, cid: meta.cid, kind: "metadata", sha256: meta.sha256, size: meta.size, provider: meta.provider, pinStatus: "pinned", refType: "certificate", refId: cert.certificateId })
  const minted = await prepareMint(env, c, user, {
    kind: "certificate",
    refId: treeId,
    entitlement: cert.treeIdHex,
    name: metadata.name,
    uri: meta.uri,
    attributes: [{ key: "certificate_id", value: cert.certificateId }, { key: "tree_id", value: cert.treeIdHex }, { key: "status", value: "active" }],
  })
  return { ...minted, certificateId: cert.certificateId }
})
