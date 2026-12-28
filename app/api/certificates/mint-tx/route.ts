import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { ipfsProvider, type UploadResult } from "@/lib/server/ipfs"
import { buildCertificateMetadata, buildTreePublicMetadata } from "@/lib/server/metadata"
import { prepareMint } from "@/lib/server/mint"

export const runtime = "nodejs"

/** The planter's public tree photo, if it is a real embedded image. Evidence photos are never published. */
function embeddedImage(dataUrl: string | null) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? "")
  return m && { type: m[1], bytes: new Uint8Array(Buffer.from(m[2], "base64")) }
}

/** Publishes the approved tree record and builds the certificate mint for a tree approved by two active Nature Heroes. */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env, { wallet: true })
  const { treeId } = await jsonBody<{ treeId: string }>(req)
  const c = convex(env)
  const cert = await c.mutation(api.server.prepareCertificate, { serverSecret: env.serverSecret, userId: user.userId, treeId: treeId as Id<"trees"> })
  const ipfs = ipfsProvider(env)
  const record = async (up: UploadResult, kind: string) => {
    await c.mutation(api.server.recordIpfsUpload, { serverSecret: env.serverSecret, cid: up.cid, kind, sha256: up.sha256, size: up.size, provider: up.provider, pinStatus: "pinned", refType: "certificate", refId: cert.certificateId })
    return up
  }
  // The same tree always gives the same files, so a retried mint publishes nothing new.
  const photo = embeddedImage(cert.publicPhoto)
  const photoUri = photo && (await record(await ipfs.uploadFile(photo.bytes, `${cert.certificateId}-tree`, photo.type), "image")).uri
  const tree = await record(await ipfs.uploadJson(buildTreePublicMetadata({ ...cert, imageUri: photoUri }), `naturre-tree-${cert.treeIdHex.slice(0, 16)}`), "tree_metadata")
  const metadata = buildCertificateMetadata({ ...cert, treeMetadataCid: tree.cid, imageUri: process.env.CERTIFICATE_IMAGE_URI || photoUri })
  const meta = await record(await ipfs.uploadJson(metadata, cert.certificateId), "metadata")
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
