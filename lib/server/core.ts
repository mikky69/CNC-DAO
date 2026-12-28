import "./guard"
import { hmac } from "@noble/hashes/hmac"
import { sha256 } from "@noble/hashes/sha256"
import {
  create,
  createCollection,
  deserializeAssetV1,
  fetchCollectionV1,
  mplCore,
  updatePlugin,
  type AssetV1,
  type CreateArgsPlugin,
} from "@metaplex-foundation/mpl-core"
import { createNoopSigner, publicKey, signerIdentity, createSignerFromKeypair, type Umi } from "@metaplex-foundation/umi"
import { createUmi } from "@metaplex-foundation/umi-bundle-defaults"
import { fromWeb3JsKeypair, toWeb3JsInstruction } from "@metaplex-foundation/umi-web3js-adapters"
import { Connection, Keypair, type Message, PublicKey, SystemInstruction, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js"
import bs58 from "bs58"
import { MEMO_PROGRAM_ID, MPL_CORE_PROGRAM_ID } from "../solana/config"

/**
 * Metaplex Core access. Naturre deploys no program of its own: every NFT is an
 * asset of the public Core program, created with the Naturre mint authority's
 * signature. See docs/NATURRE_BLOCKCHAIN_INTEGRATION_GUIDE.md for what Core enforces and what the
 * backend enforces.
 */

export type AssetKind = "clan" | "certificate" | "collection"
export type Attribute = { key: string; value: string }
export type Chain = { connection: Connection; umi: Umi; authority: Keypair }

export function openChain(rpcUrl: string, authority: Keypair): Chain {
  const umi = createUmi(rpcUrl, "confirmed").use(mplCore())
  umi.use(signerIdentity(createSignerFromKeypair(umi, fromWeb3JsKeypair(authority))))
  return { connection: new Connection(rpcUrl, "confirmed"), umi, authority }
}

/**
 * The asset keypair is derived, not random, so one entitlement (an account +
 * clan, or a tree) always maps to one address. Core refuses to create an asset
 * at an address that was ever used, even after a burn, so retries and races
 * cannot produce a second NFT.
 */
export function assetKeypair(seedSecret: string, kind: AssetKind, key: string): Keypair {
  return Keypair.fromSeed(hmac(sha256, seedSecret, `naturre:asset:v1:${kind}:${key}`))
}

/**
 * Clan Identity: frozen forever. With authority `None` nobody, including
 * Naturre, can thaw, transfer or burn it, and its name/URI cannot change.
 */
const SOULBOUND: CreateArgsPlugin[] = [
  { type: "PermanentFreezeDelegate", frozen: true, authority: { type: "None" } },
  { type: "ImmutableMetadata" },
]

export type MintRequest = {
  kind: "clan" | "certificate"
  asset: Keypair
  collection: string
  owner: string
  name: string
  uri: string
  attributes: Attribute[]
  /** Paid inside the mint transaction, so a failed mint never keeps the fee. */
  fee: { lamports: number; treasury: string }
  recent: { blockhash: string; lastValidBlockHeight: number }
}

/** Builds a mint signed by everyone except the owner's wallet, which pays for everything and must sign to submit it. */
export async function buildMintTx(chain: Chain, r: MintRequest): Promise<string> {
  const { umi, authority } = chain
  const owner = new PublicKey(r.owner)
  const core = create(umi, {
    asset: createSignerFromKeypair(umi, fromWeb3JsKeypair(r.asset)),
    collection: { publicKey: publicKey(r.collection) },
    owner: publicKey(r.owner),
    payer: createNoopSigner(publicKey(r.owner)),
    authority: umi.identity,
    name: r.name,
    uri: r.uri,
    plugins: [{ type: "Attributes", attributeList: r.attributes }, ...(r.kind === "clan" ? SOULBOUND : [])],
  })
    .getInstructions()
    .map(toWeb3JsInstruction)
  const payment = SystemProgram.transfer({ fromPubkey: owner, toPubkey: new PublicKey(r.fee.treasury), lamports: r.fee.lamports })
  const tx = new Transaction({ feePayer: owner, ...r.recent }).add(payment, ...core)
  tx.partialSign(authority, r.asset)
  return tx.serialize({ requireAllSignatures: false }).toString("base64")
}

/**
 * Builds a fee refund for the treasury wallet to sign. The mint authority signs
 * first as fee payer, so the signature is already known here. The memo keeps
 * two equal refunds from being the same transaction.
 */
export function buildRefundTx(chain: Chain, r: { asset: string; treasury: string; to: string; lamports: number; recent: MintRequest["recent"] }) {
  const treasury = new PublicKey(r.treasury)
  const transaction = new Transaction({ feePayer: chain.authority.publicKey, ...r.recent }).add(
    SystemProgram.transfer({ fromPubkey: treasury, toPubkey: new PublicKey(r.to), lamports: r.lamports }),
    new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(`naturre-refund:${r.asset}`) }),
  )
  transaction.partialSign(chain.authority)
  return { transaction, signature: bs58.encode(transaction.signature!) }
}

/**
 * True once a transaction can no longer land. The margin (about 40 s) covers
 * RPC nodes that answer from slightly different heights.
 */
export const LAPSE_MARGIN = 100
export const hasLapsed = (finalizedHeight: number, lastValidBlockHeight: number) => finalizedHeight > lastValidBlockHeight + LAPSE_MARGIN

export type ChainAsset = {
  owner: string
  uri: string
  collection: string | null
  frozen: boolean
  attributes: Attribute[]
}

function toChainAsset(a: AssetV1): ChainAsset {
  return {
    owner: a.owner,
    uri: a.uri,
    collection: a.updateAuthority.type === "Collection" ? a.updateAuthority.address ?? null : null,
    frozen: a.permanentFreezeDelegate?.frozen ?? false,
    attributes: a.attributes?.attributeList ?? [],
  }
}

/** Reads assets from chain. `null` = never created, `"burned"` = destroyed by its owner. */
export async function readAssets(
  chain: Chain,
  addresses: string[],
  commitment: "confirmed" | "finalized" = "finalized",
): Promise<{ slot: number; assets: (ChainAsset | "burned" | null)[] }> {
  const assets: (ChainAsset | "burned" | null)[] = []
  let slot = 0
  for (let i = 0; i < addresses.length; i += 100) {
    const page = addresses.slice(i, i + 100)
    const res = await chain.connection.getMultipleAccountsInfoAndContext(page.map((a) => new PublicKey(a)), commitment)
    slot = slot ? Math.min(slot, res.context.slot) : res.context.slot
    res.value.forEach((info, n) => {
      if (!info || !info.owner.equals(MPL_CORE_PROGRAM_ID)) return assets.push(null)
      // Core leaves a 1-byte tombstone after a burn.
      if (info.data.length <= 1) return assets.push("burned")
      assets.push(
        toChainAsset(
          deserializeAssetV1({
            publicKey: publicKey(page[n]),
            data: info.data,
            executable: info.executable,
            lamports: { basisPoints: BigInt(info.lamports), identifier: "SOL", decimals: 9 },
            owner: publicKey(info.owner.toBase58()),
          }),
        ),
      )
    })
  }
  return { slot, assets }
}

/**
 * Finds the transaction that created an asset and the payment it actually made.
 * `null` while RPC history lags. Anyone can mention the address in a
 * transaction of their own, even before the mint, so the mint is recognised by
 * the asset key's signature: only the server has that key, and it signs mints only.
 */
export async function findMintTransaction(chain: Chain, asset: string) {
  const sigs = await chain.connection.getSignaturesForAddress(new PublicKey(asset), {}, "finalized")
  for (const { signature, slot } of sigs.filter((s) => !s.err).reverse()) {
    const tx = await chain.connection.getTransaction(signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 })
    if (!tx) return null
    if (tx.version !== "legacy") continue // mints are always legacy transactions
    const { signatures, instructions } = Transaction.populate(tx.transaction.message as Message, tx.transaction.signatures)
    if (!signatures.some((s) => s.publicKey.toBase58() === asset)) continue
    const { fromPubkey, toPubkey, lamports } = SystemInstruction.decodeTransfer(instructions[0])
    return { signature, slot, wallet: fromPubkey.toBase58(), treasury: toPubkey.toBase58(), feeLamports: Number(lamports) }
  }
  return null
}

async function sendAsAuthority(chain: Chain, ixs: TransactionInstruction[], extra: Keypair[] = []) {
  const recent = await chain.connection.getLatestBlockhash("confirmed")
  const tx = new Transaction({ feePayer: chain.authority.publicKey, ...recent }).add(...ixs)
  tx.sign(chain.authority, ...extra)
  const signature = await chain.connection.sendRawTransaction(tx.serialize())
  const res = await chain.connection.confirmTransaction({ signature, ...recent }, "confirmed")
  if (res.value.err) throw new Error(`Transaction ${signature} failed: ${JSON.stringify(res.value.err)}`)
  return signature
}

/** Mirrors a moderation status onto the asset so third parties can read it from chain. */
export async function writeStatus(chain: Chain, asset: string, collection: string, status: string): Promise<string | null> {
  const current = (await readAssets(chain, [asset], "confirmed")).assets[0]
  if (!current) throw new Error(`Asset ${asset} could not be read`) // a lagging RPC node, not a burn
  if (current === "burned") return null
  const attributeList = [...current.attributes.filter((a) => a.key !== "status"), { key: "status", value: status }]
  const ixs = updatePlugin(chain.umi, {
    asset: publicKey(asset),
    collection: publicKey(collection),
    plugin: { type: "Attributes", attributeList },
  }).getInstructions()
  return sendAsAuthority(chain, ixs.map(toWeb3JsInstruction))
}

/** Creates a collection owned by the mint authority, or returns the existing one. */
export async function ensureCollection(chain: Chain, keypair: Keypair, name: string, uri: string) {
  const address = keypair.publicKey.toBase58()
  if (await chain.connection.getAccountInfo(keypair.publicKey, "confirmed")) {
    const existing = await fetchCollectionV1(chain.umi, publicKey(address))
    if (existing.updateAuthority !== chain.authority.publicKey.toBase58()) throw new Error(`Collection ${address} has another authority`)
    return { address, uri: existing.uri, created: false }
  }
  const ixs = createCollection(chain.umi, { collection: createSignerFromKeypair(chain.umi, fromWeb3JsKeypair(keypair)), name, uri }).getInstructions()
  await sendAsAuthority(chain, ixs.map(toWeb3JsInstruction), [keypair])
  return { address, uri, created: true }
}
