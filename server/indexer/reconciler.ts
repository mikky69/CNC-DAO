import { PublicKey, type Connection } from "@solana/web3.js"
import type { Program } from "@coral-xyz/anchor"
import type { Naturre } from "../../lib/solana/idl/naturre"
import type { NaturreClan } from "../../lib/solana/idl/naturre_clan"
import { normalize } from "./normalize"
import type { IndexerSink } from "./sink"

export type ReconcileReport = { trees: number; certificates: number; memberships: number; categories: number; missingOffchain: string[]; ownershipChanges: number }

/**
 * Rebuilds the Convex cache from authoritative account state. Safe to run
 * any time; account snapshots override event-derived fields.
 */
export async function reconcile(o: {
  connection: Connection
  naturre: Program<Naturre>
  clan: Program<NaturreClan>
  sink: IndexerSink
}): Promise<ReconcileReport> {
  const slot = await o.connection.getSlot("finalized")
  const report: ReconcileReport = { trees: 0, certificates: 0, memberships: 0, categories: 0, missingOffchain: [], ownershipChanges: 0 }
  const push = async (kind: "tree" | "certificate" | "membership" | "category", address: PublicKey, account: unknown) => {
    const r = await o.sink.applySnapshot({ kind, address: address.toBase58(), slot, data: normalize(account) })
    if (r === "missing_offchain") report.missingOffchain.push(`${kind}:${address.toBase58()}`)
  }
  for (const t of await o.naturre.account.treeRecord.all()) { await push("tree", t.publicKey, t.account); report.trees++ }
  for (const c of await o.naturre.account.certificateRecord.all()) { await push("certificate", c.publicKey, c.account); report.certificates++ }
  for (const m of await o.clan.account.membership.all()) { await push("membership", m.publicKey, m.account); report.memberships++ }
  for (const c of await o.clan.account.clanCategory.all()) { await push("category", c.publicKey, c.account); report.categories++ }
  report.ownershipChanges = await trackOwnership(o.connection, o.sink, slot)
  return report
}

/** Metaplex Core AssetV1: byte 0 = Key (1 = AssetV1), bytes 1..33 = owner. */
export function coreAssetOwner(data: Buffer | Uint8Array): string | null {
  if (data.length < 33 || data[0] !== 1) return null
  return new PublicKey(data.subarray(1, 33)).toBase58()
}

/** Certificates are transferable: refresh current holders from chain. */
export async function trackOwnership(connection: Connection, sink: IndexerSink, slot: number, commitment: "finalized" | "confirmed" = "finalized"): Promise<number> {
  const assets = await sink.listCertificateAssets()
  let changes = 0
  for (let i = 0; i < assets.length; i += 100) {
    const batch = assets.slice(i, i + 100)
    const infos = await connection.getMultipleAccountsInfo(batch.map((a) => new PublicKey(a.asset)), commitment)
    for (let j = 0; j < batch.length; j++) {
      const owner = infos[j] ? coreAssetOwner(infos[j]!.data) : null
      if (owner && (await sink.recordOwnership({ asset: batch[j].asset, owner, slot }))) changes++
    }
  }
  return changes
}
