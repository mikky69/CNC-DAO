import { Keypair, PublicKey } from "@solana/web3.js"
import { api } from "@/convex/_generated/api"
import type { Id } from "@/convex/_generated/dataModel"
import { HttpError, convex, jsonBody, requireUser, route } from "@/lib/server/context"
import { loadAttestor } from "@/lib/server/identity"
import { IpfsDisabledError, ipfsProvider } from "@/lib/server/ipfs"
import { buildCertificateMetadata } from "@/lib/server/metadata"
import { buildMintCertificateTx, certificatePreflight, programs } from "@/lib/server/solana"
import { certificateIdString, certificatePda as certificatePdaFor, fromHex } from "@/lib/solana/pdas"

export const runtime = "nodejs"

/**
 * Builds the certificate mint for a tree verified on-chain by two Nature
 * Heroes. Verification facts are read from chain, never from Convex.
 * Certificate fees are not charged: the fee policy is unresolved and the
 * programme rejects any non-zero fee mode.
 */
export const POST = route(async (req, env) => {
  const user = await requireUser(req, env, { wallet: true })
  const { treeId } = await jsonBody<{ treeId: string }>(req)
  const c = convex(env)
  const tree = await c.query(api.server.getTreeForChain, { serverSecret: env.serverSecret, userId: user.userId, treeId: treeId as Id<"trees"> })
  if (!tree) throw new HttpError(404, "Tree not found")
  if (!tree.treeIdBytesHex) throw new HttpError(409, "Tree is not registered on-chain")
  const ipfs = ipfsProvider(env)
  if (!ipfs.enabled) throw new IpfsDisabledError()

  const p = programs(env.rpcUrl)
  const preflight = await certificatePreflight(p, fromHex(tree.treeIdBytesHex))
  const recent = await p.connection.getLatestBlockhash("confirmed")
  const currentBlockHeight = await p.connection.getBlockHeight("confirmed")
  const asset = Keypair.generate()
  const certificatePda = certificatePdaFor(p.naturre.programId, preflight.treePda).toBase58()

  const { mintRecordId, reservedNumber } = await c.mutation(api.server.reserveCertificateNumber, {
    serverSecret: env.serverSecret,
    userId: user.userId,
    treeId: treeId as Id<"trees">,
    wallet: user.wallet!,
    expectedAccount: certificatePda,
    assetAddress: asset.publicKey.toBase58(),
    onChainCertificateCount: Number(preflight.config.certificateCount.toString()),
    currentBlockHeight,
    lastValidBlockHeight: recent.lastValidBlockHeight,
  })
  try {
    const verifiedAt = new Date(Number(preflight.tree.verifiedAt.toString()) * 1000).toISOString()
    const meta = await ipfs.uploadJson(
      buildCertificateMetadata({
        certificateId: certificateIdString(reservedNumber),
        certificateNumber: reservedNumber,
        treeIdHex: tree.treeIdBytesHex,
        treePda: preflight.treePda.toBase58(),
        species: tree.species,
        region: tree.location,
        plantingDate: tree.plantingDate,
        verifiedAt,
        approvals: preflight.tree.approvalsCount,
        treeMetadataCid: preflight.tree.metadataCid,
        imageUri: process.env.CERTIFICATE_IMAGE_URI ?? null,
      }),
      `naturre-certificate-${reservedNumber}`,
    )
    await c.mutation(api.server.recordIpfsUpload, { serverSecret: env.serverSecret, cid: meta.cid, kind: "metadata", sha256: meta.sha256, size: meta.size, provider: meta.provider, pinStatus: "pinned", refType: "certificate", refId: certificatePda })
    const built = await buildMintCertificateTx(p, {
      holder: new PublicKey(user.wallet!),
      attestor: loadAttestor(env.attestorSecretKey),
      accountHash: user.accountHash,
      metadataUri: meta.uri,
      preflight,
      asset,
      recent,
    })
    return { mintRecordId, certificateId: certificateIdString(reservedNumber), transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, certificatePda: built.certificatePda, asset: built.asset }
  } catch (e) {
    await c.mutation(api.server.updateMintRecord, { serverSecret: env.serverSecret, mintRecordId, status: "failed", error: (e as Error).message.slice(0, 300) }).catch(() => {})
    throw e
  }
})
