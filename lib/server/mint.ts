import "./guard"
import { fetchCollectionV1 } from "@metaplex-foundation/mpl-core"
import { publicKey } from "@metaplex-foundation/umi"
import { PublicKey, VersionedTransaction } from "@solana/web3.js"
import type { ConvexHttpClient } from "convex/browser"
import { api } from "../../convex/_generated/api"
import type { Doc } from "../../convex/_generated/dataModel"
import { HttpError, type RequestUser } from "./context"
import { LAPSE_MARGIN, assetKeypair, buildMintTx, findMintTransaction, hasLapsed, openChain, readAssets, writeStatus, type Attribute, type Chain } from "./core"
import type { ServerEnv } from "./env"
import { loadMintAuthority } from "./identity"
import { ipfsProvider } from "./ipfs"
import { solPrice, usdToLamports } from "./price"

/** Minting: prepare a transaction, settle its outcome from chain, keep statuses in step. */

export const mintChain = (env: ServerEnv) => openChain(env.rpcUrl, loadMintAuthority(env.mintAuthoritySecretKey))

/** Collection addresses are derived like asset addresses, so they need no configuration. */
export const collectionKeypair = (env: ServerEnv, kind: "clan" | "certificate", categoryId?: number | null) =>
  assetKeypair(env.assetSeedSecret, "collection", kind === "clan" ? `clan:${categoryId}` : "certificate")

/** Naturre's fee for either NFT, on top of what the network charges. */
export const MINT_FEE_USD = 1

const sol = (lamports: number) => `${lamports / 1_000_000_000} SOL`

type MintInput = {
  kind: "clan" | "certificate"
  refId: string
  categoryId?: number
  /** One entitlement = one asset address. */
  entitlement: string
  name: string
  uri: string
  attributes: Attribute[]
}

export async function prepareMint(env: ServerEnv, c: ConvexHttpClient, user: RequestUser, m: MintInput) {
  const treasury = env.treasury
  if (!treasury) throw new HttpError(503, "Minting is not open yet: no treasury wallet has been set")
  const wallet = user.wallet!
  const chain = mintChain(env)
  const asset = assetKeypair(env.assetSeedSecret, m.kind, m.entitlement)
  const assetAddress = asset.publicKey.toBase58()
  const collection = collectionKeypair(env, m.kind, m.categoryId).publicKey.toBase58()

  if ((await readAssets(chain, [assetAddress], "confirmed")).assets[0]) {
    // Minted earlier, but the page closed before it was confirmed: record it now.
    for (const rec of await c.query(api.server.listOpenMints, { serverSecret: env.serverSecret })) {
      if (rec.asset === assetAddress) await settleMint(env, c, chain, rec)
    }
    throw new HttpError(409, "This NFT has already been minted. It will appear in your dashboard shortly.")
  }

  // Read the height before the counter: every mint that landed by then is in the counter.
  const finalizedHeight = await chain.connection.getBlockHeight("finalized")
  const onChain = await fetchCollectionV1(chain.umi, publicKey(collection), { commitment: "finalized" }).catch((e) => {
    if (e?.name === "AccountNotFoundError") throw new HttpError(503, "Minting is not set up on this network yet")
    throw e
  })

  const price = await solPrice(env.priceRpcUrl)
  const feeLamports = usdToLamports(MINT_FEE_USD, price)
  const recent = await chain.connection.getLatestBlockhash("confirmed")
  const transaction = await buildMintTx(chain, {
    kind: m.kind,
    asset,
    collection,
    owner: wallet,
    name: m.name,
    uri: m.uri,
    attributes: m.attributes,
    fee: { lamports: feeLamports, treasury },
    recent,
  })
  const mintRecordId = await c.mutation(api.server.reserveMint, {
    serverSecret: env.serverSecret,
    kind: m.kind,
    userId: user.userId,
    refId: m.refId,
    wallet,
    asset: assetAddress,
    metadataUri: m.uri,
    feeLamports,
    solUsd: price.usd,
    treasury,
    lastValidBlockHeight: recent.lastValidBlockHeight,
    finalizedHeight: finalizedHeight - LAPSE_MARGIN,
    onChainMinted: onChain.numMinted,
  })
  const totalLamports = await simulateCost(chain, transaction, wallet)
  return {
    mintRecordId,
    transaction,
    asset: assetAddress,
    quote: {
      feeUsd: MINT_FEE_USD,
      feeLamports,
      solUsd: price.usd,
      quotedAt: new Date().toISOString(),
      networkLamports: totalLamports - feeLamports,
      totalLamports,
    },
  }
}

/** Runs the mint without submitting it: returns exactly what the user would pay, or a readable reason it would fail. */
async function simulateCost(chain: Chain, base64: string, wallet: string): Promise<number> {
  const before = await chain.connection.getBalance(new PublicKey(wallet), "confirmed")
  const { value } = await chain.connection.simulateTransaction(VersionedTransaction.deserialize(Buffer.from(base64, "base64")), {
    sigVerify: false,
    commitment: "confirmed",
    accounts: { encoding: "base64", addresses: [wallet] },
  })
  const after = value.accounts?.[0]?.lamports
  if (!value.err && after !== undefined) return before - after
  const reason = `${JSON.stringify(value.err)} ${(value.logs ?? []).join("\n")}`
  if (reason.includes("already in use")) throw new HttpError(409, "This NFT has already been minted")
  if (/insufficient|AccountNotFound|debit an account/i.test(reason)) {
    throw new HttpError(402, `Your wallet does not have enough SOL for this mint (balance ${sol(before)})`)
  }
  console.error("[mint] simulation failed", reason)
  throw new HttpError(502, "The network rejected this mint. Nothing was charged. Please try again.")
}

/**
 * Finds out what happened to a mint, using only the chain. A mint counts when
 * the asset exists at finalized commitment, in our collection, and its
 * transaction made exactly the payment we asked for. Nothing the browser
 * reports is trusted.
 */
export async function settleMint(env: ServerEnv, c: ConvexHttpClient, chain: Chain, rec: Doc<"mintRecords">): Promise<"confirmed" | "pending" | "expired"> {
  const finalizedHeight = await chain.connection.getBlockHeight("finalized")
  const asset = (await readAssets(chain, [rec.asset])).assets[0]
  if (!asset) {
    if (!hasLapsed(finalizedHeight, rec.lastValidBlockHeight)) return "pending"
    await c.mutation(api.server.updateMintRecord, { serverSecret: env.serverSecret, mintRecordId: rec._id, status: "expired" })
    return "expired"
  }
  const tx = await findMintTransaction(chain, rec.asset)
  if (!tx) return "pending"
  if (asset !== "burned") {
    const collection = collectionKeypair(env, rec.kind, rec.categoryId).publicKey.toBase58()
    if (asset.collection !== collection || (rec.kind === "clan" && (!asset.frozen || asset.owner !== tx.wallet))) {
      throw new Error(`Asset ${rec.asset} does not match its mint record`)
    }
  }
  await c.mutation(api.server.recordMint, {
    serverSecret: env.serverSecret,
    asset: rec.asset,
    owner: asset === "burned" ? "" : asset.owner,
    metadataUri: asset === "burned" ? rec.metadataUri : asset.uri,
    wallet: tx.wallet,
    treasury: tx.treasury,
    feeLamports: tx.feeLamports,
    txSignature: tx.signature,
    slot: tx.slot,
  })
  return "confirmed"
}

type RefundAttempt = { asset: string; signature: string; lastValidBlockHeight: number }

/** Reads a refund's outcome from chain. `lapsed` means it can never land, so a new one may be built. */
export async function settleRefund(env: ServerEnv, c: ConvexHttpClient, chain: Chain, r: RefundAttempt): Promise<"paid" | "open" | "lapsed"> {
  // Height first: if it is past expiry, the lookup that follows is conclusive.
  const height = await chain.connection.getBlockHeight("finalized")
  const status = (await chain.connection.getSignatureStatuses([r.signature], { searchTransactionHistory: true })).value[0]
  if (status && !status.err) {
    if (status.confirmationStatus !== "finalized") return "open"
    await c.mutation(api.refunds.markPaid, { serverSecret: env.serverSecret, asset: r.asset, signature: r.signature })
    return "paid"
  }
  return hasLapsed(height, r.lastValidBlockHeight) ? "lapsed" : "open"
}

/** Writes pending status changes onto their Core assets. Returns how many were written. */
export async function syncStatuses(env: ServerEnv, c: ConvexHttpClient, only?: string): Promise<number> {
  const rows = (await c.query(api.server.listStatusSync, { serverSecret: env.serverSecret })).filter((r) => !only || r.asset === only)
  if (!rows.length) return 0
  const chain = mintChain(env)
  for (const r of rows) {
    const txSignature = await writeStatus(chain, r.asset, collectionKeypair(env, r.kind, r.categoryId).publicKey.toBase58(), r.status)
    await c.mutation(api.server.markStatusSynced, { serverSecret: env.serverSecret, asset: r.asset, status: r.status, txSignature })
  }
  return rows.length
}

/** Owner and status straight from chain. Also refreshes the stored owner, so a lookup never leaves it stale. */
export async function liveCertificate(env: ServerEnv, c: ConvexHttpClient, asset: string) {
  const { slot, assets } = await readAssets(mintChain(env), [asset])
  const a = assets[0]
  if (!a) throw new HttpError(503, "The network could not be read just now. Please try again.")
  const owner = a === "burned" ? "" : a.owner
  await c.mutation(api.server.setCertificateHolder, { serverSecret: env.serverSecret, asset, holder: owner, slot })
  const genuine = a === "burned" || a.collection === collectionKeypair(env, "certificate").publicKey.toBase58()
  return { owner: owner || null, burned: a === "burned", genuine, status: a === "burned" ? null : a.attributes.find((x) => x.key === "status")?.value ?? null }
}

/** Reads stored files back and compares them with their recorded hash. Returns how many are missing or wrong. */
async function checkFiles(env: ServerEnv, c: ConvexHttpClient) {
  const ipfs = ipfsProvider(env)
  if (!ipfs.enabled) return 0
  let missing = 0
  for (const f of await c.query(api.server.listUploadsToCheck, { serverSecret: env.serverSecret, limit: 20 })) {
    const ok = await ipfs.verify(f.cid, f.sha256).catch(() => false)
    if (!ok) missing++
    await c.mutation(api.server.markUploadChecked, { serverSecret: env.serverSecret, id: f._id, ok })
  }
  return missing
}

/** One full pass: open mints, open refunds, status updates, certificate owners, stored files. */
export async function reconcile(env: ServerEnv, c: ConvexHttpClient) {
  const chain = mintChain(env)
  const report = { confirmed: 0, expired: 0, pending: 0, refundsPaid: 0, statuses: 0, holdersChanged: 0, filesMissing: 0, errors: [] as string[] }
  for (const rec of await c.query(api.server.listOpenMints, { serverSecret: env.serverSecret })) {
    try {
      report[await settleMint(env, c, chain, rec)]++
    } catch (e) {
      report.errors.push((e as Error).message)
    }
  }
  for (const r of await c.query(api.refunds.listOpen, { serverSecret: env.serverSecret })) {
    try {
      if ((await settleRefund(env, c, chain, r)) === "paid") report.refundsPaid++
    } catch (e) {
      report.errors.push((e as Error).message)
    }
  }
  try {
    report.statuses = await syncStatuses(env, c)
  } catch (e) {
    report.errors.push((e as Error).message)
  }
  const certs = await c.query(api.server.listCertificateAssets, { serverSecret: env.serverSecret })
  const { slot, assets } = await readAssets(chain, certs.map((x) => x.asset))
  for (let i = 0; i < certs.length; i++) {
    const a = assets[i]
    if (a === null) continue // never treat a missing read as a burn
    const holder = a === "burned" ? "" : a.owner
    if (holder === certs[i].holder) continue
    await c.mutation(api.server.setCertificateHolder, { serverSecret: env.serverSecret, asset: certs[i].asset, holder, slot })
    report.holdersChanged++
  }
  report.filesMissing = await checkFiles(env, c)
  if (report.filesMissing) report.errors.push(`${report.filesMissing} stored file(s) could not be read back`)
  return report
}

