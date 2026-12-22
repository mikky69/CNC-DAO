/**
 * Measures the real cost of every transaction recorded in qa-evidence.json.
 *
 *   tsx scripts/qa/cost-report.ts <localnet|devnet> [rpcUrl]
 *
 * For each signature: the fee actually charged (base + priority), and every
 * account the transaction created (zero lamports before, non-zero after), with
 * its data size. Rent is reported two ways:
 *   - as charged on this cluster;
 *   - repriced at the live Devnet/Mainnet rate (2,575 lamports per byte,
 *     including the 128-byte account overhead), which differs from
 *     solana-test-validator's legacy 6,960 lamports per byte.
 * Rent is refundable when an account is closed; fees are not.
 * Writes artifacts/naturre-<cluster>/costs.json. Reads public chain data only.
 */
import { Connection, PublicKey } from "@solana/web3.js"
import { readFileSync, writeFileSync } from "node:fs"

const cluster = process.argv[2] as "localnet" | "devnet"
if (cluster !== "localnet" && cluster !== "devnet") throw new Error("usage: cost-report.ts <localnet|devnet> [rpcUrl]")
const rpc = process.argv[3] ?? (cluster === "localnet" ? "http://127.0.0.1:8899" : "https://api.devnet.solana.com")
if (/mainnet/i.test(rpc)) throw new Error("refusing a mainnet RPC")
const LIVE_LAMPORTS_PER_BYTE = 2575
const liveRent = (dataLen: number) => (128 + dataLen) * LIVE_LAMPORTS_PER_BYTE

const conn = new Connection(rpc, "confirmed")
const dir = `artifacts/naturre-${cluster}`
const ev = JSON.parse(readFileSync(`${dir}/qa-evidence.json`, "utf8"))

type Row = {
  label: string; signature: string; slot: number; feeLamports: number; baseFeeLamports: number; priorityFeeLamports: number
  signatures: number; computeUnits: number | null
  created: { address: string; owner: string; dataLen: number; rentCharged: number; rentLive: number }[]
  rentChargedLamports: number; rentLiveLamports: number
}

async function measure(label: string, signature: string): Promise<Row | null> {
  const tx = await conn.getTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" })
  if (!tx?.meta) return null
  if (tx.meta.err) return null // failed/rejected transactions are not part of the cost model
  const keys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses }).staticAccountKeys
  const nSig = tx.transaction.signatures.length
  const base = 5000 * nSig
  const created: Row["created"] = []
  for (let i = 0; i < keys.length; i++) {
    if (tx.meta.preBalances[i] === 0 && tx.meta.postBalances[i] > 0) {
      const info = await conn.getAccountInfo(keys[i] as PublicKey)
      const dataLen = info?.data.length ?? 0
      created.push({ address: keys[i].toBase58(), owner: info?.owner.toBase58() ?? "closed", dataLen, rentCharged: tx.meta.postBalances[i], rentLive: liveRent(dataLen) })
    }
  }
  return {
    label, signature, slot: tx.slot, feeLamports: tx.meta.fee, baseFeeLamports: base, priorityFeeLamports: tx.meta.fee - base,
    signatures: nSig, computeUnits: tx.meta.computeUnitsConsumed ?? null, created,
    rentChargedLamports: created.reduce((a, c) => a + c.rentCharged, 0),
    rentLiveLamports: created.reduce((a, c) => a + c.rentLive, 0),
  }
}

async function main() {
const rows: Row[] = []
for (const [label, sigs] of Object.entries(ev.signatures as Record<string, string[]>)) {
  for (const s of sigs) {
    const r = await measure(label, s)
    if (r) rows.push(r)
  }
}

// one representative (first successful) per action
const byAction = new Map<string, Row>()
for (const r of rows) {
  const action = r.label.replace(/:(heroA|heroB|Terra|Sylvia)$/, "")
  if (!byAction.has(action)) byAction.set(action, r)
}
const summary = [...byAction.entries()].map(([action, r]) => ({
  action, feeLamports: r.feeLamports, priorityFeeLamports: r.priorityFeeLamports, signatures: r.signatures, computeUnits: r.computeUnits,
  accountsCreated: r.created.map((c) => ({ owner: c.owner, dataLen: c.dataLen })), rentLiveLamports: r.rentLiveLamports, rentChargedLamports: r.rentChargedLamports,
  totalLiveLamports: r.feeLamports + r.rentLiveLamports,
}))

writeFileSync(`${dir}/costs.json`, JSON.stringify({ cluster, rpc, measuredAt: new Date().toISOString(), liveLamportsPerByte: LIVE_LAMPORTS_PER_BYTE, summary, transactions: rows }, null, 2))
console.table(summary.map((s) => ({ action: s.action, fee: s.feeLamports, prio: s.priorityFeeLamports, sigs: s.signatures, cu: s.computeUnits, sizes: s.accountsCreated.map((a) => a.dataLen).join("+"), rentLive: s.rentLiveLamports, totalLive: s.totalLiveLamports })))
console.log(`wrote ${dir}/costs.json (${rows.length} transactions)`)
}
main().catch((e) => { console.error(e); process.exit(1) })
