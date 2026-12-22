/**
 * Initializes deployed Naturre programs on localnet or devnet (never mainnet).
 *
 *   tsx scripts/deploy/init-cluster.ts <localnet|devnet>
 *
 * Env:
 *   NATURRE_DEPLOYER_KEYPAIR   upgrade authority = super admin (required)
 *   NATURRE_ATTESTOR_PUBKEY    attestor public key (the server's co-signing key)
 *   KUBO_API_URL               IPFS node for collection metadata (default http://127.0.0.1:5001)
 *   DEVNET_RPC_URL             optional devnet RPC (genesis hash is verified)
 *
 * Idempotent: each step is skipped if its account already exists. Writes only
 * PUBLIC addresses and signatures to artifacts/naturre-<cluster>/deployment.json.
 * Fees stay DISABLED; no treasury or price feed is configured.
 */
import { AnchorProvider, Program, Wallet } from "@coral-xyz/anchor"
import { Connection, Keypair, PublicKey } from "@solana/web3.js"
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"
import { sha256 } from "@noble/hashes/sha256"
import clanIdl from "../../lib/solana/idl/naturre_clan.json"
import naturreIdl from "../../lib/solana/idl/naturre.json"
import type { NaturreClan } from "../../lib/solana/idl/naturre_clan"
import type { Naturre } from "../../lib/solana/idl/naturre"
import * as P from "../../lib/solana/pdas"
import manifest from "../../assets/nft-templates/manifest.json"

const MPL_CORE = new PublicKey("CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d")
const GENESIS = { devnet: "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG", mainnet: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d" }

const cluster = process.argv[2]
if (cluster !== "localnet" && cluster !== "devnet") {
  console.error("REFUSED: cluster must be explicitly 'localnet' or 'devnet'")
  process.exit(1)
}
const rpc = cluster === "localnet" ? "http://127.0.0.1:8899" : process.env.DEVNET_RPC_URL ?? "https://api.devnet.solana.com"
if (/mainnet/i.test(rpc)) throw new Error(`REFUSED: RPC looks like mainnet: ${rpc}`)

const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p.replace(/^~/, homedir()), "utf8"))))
const deployerPath = process.env.NATURRE_DEPLOYER_KEYPAIR
if (!deployerPath) throw new Error("NATURRE_DEPLOYER_KEYPAIR is required")
const deployer = load(deployerPath)
const attestor = new PublicKey(process.env.NATURRE_ATTESTOR_PUBKEY ?? "")
const kubo = (process.env.KUBO_API_URL ?? "http://127.0.0.1:5001").replace(/\/$/, "")
const keyDir = path.join(homedir(), ".config/solana", `naturre-${cluster}`)
const outDir = path.join("artifacts", `naturre-${cluster}`)
mkdirSync(keyDir, { recursive: true, mode: 0o700 })
mkdirSync(outDir, { recursive: true })

function keypairFile(name: string) {
  const p = path.join(keyDir, `${name}.json`)
  if (!existsSync(p)) writeFileSync(p, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 })
  return load(p)
}

async function ipfsAdd(bytes: Uint8Array, name: string, type: string) {
  const form = new FormData()
  form.append("file", new Blob([bytes as unknown as ArrayBuffer], { type }), name)
  const r = await fetch(`${kubo}/api/v0/add?cid-version=1&pin=true&raw-leaves=true`, { method: "POST", body: form })
  if (!r.ok) throw new Error(`IPFS add failed (${r.status}). Is the IPFS node running?`)
  const { Hash } = (await r.json()) as { Hash: string }
  return { cid: Hash, sha256: Buffer.from(sha256(bytes)).toString("hex"), size: bytes.length }
}
const canonical = (v: unknown): string => {
  const s = (x: any): any => (Array.isArray(x) ? x.map(s) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, s(x[k])])) : x)
  return JSON.stringify(s(v))
}

async function main() {
  const connection = new Connection(rpc, "confirmed")
  const genesis = await connection.getGenesisHash()
  if (genesis === GENESIS.mainnet) throw new Error("REFUSED: RPC is mainnet")
  if (cluster === "devnet" && genesis !== GENESIS.devnet) throw new Error(`REFUSED: RPC is not devnet (${genesis})`)
  const provider = new AnchorProvider(connection, new Wallet(deployer), { commitment: "confirmed" })
  const clan = new Program<NaturreClan>(clanIdl as unknown as NaturreClan, provider)
  const naturre = new Program<Naturre>(naturreIdl as unknown as Naturre, provider)
  const report: Record<string, unknown> = {
    cluster, rpc, genesis, at: new Date().toISOString(),
    deployer: deployer.publicKey.toBase58(), attestor: attestor.toBase58(),
    programs: { naturre: naturre.programId.toBase58(), naturre_clan: clan.programId.toBase58() },
    signatures: {} as Record<string, string>, accounts: {} as Record<string, string>, ipfs: {} as Record<string, unknown>,
  }
  const sigs = report.signatures as Record<string, string>
  const accts = report.accounts as Record<string, string>
  const ipfs = report.ipfs as Record<string, unknown>
  const startBal = await connection.getBalance(deployer.publicKey)

  console.log(`cluster=${cluster} rpc=${rpc} deployer=${deployer.publicKey.toBase58()} attestor=${attestor.toBase58()}`)

  // ── Collection metadata on IPFS (real uploads, CIDv1) ──
  const root = (manifest as any).sourceRoot as string
  const catMeta: Record<number, string> = {}
  for (const id of [1, 2]) {
    const c = (manifest as any).categories[String(id)]
    const file = c.templates[0].file as string
    const img = await ipfsAdd(new Uint8Array(readFileSync(path.join(root, file))), `${c.name.toLowerCase()}-template.png`, "image/png")
    if (img.sha256 !== c.templates[0].sha256) throw new Error(`template hash mismatch for ${c.name}`)
    const meta = {
      name: `Naturre ${c.name} Clan`,
      symbol: id === 1 ? "NTRA" : "NSYL",
      description: `${c.name}, ${c.guardianTitle}. Non-transferable Naturre Clan Identity collection.${cluster !== "localnet" ? " DEVNET TEST COLLECTION." : " LOCALNET TEST COLLECTION."}`,
      image: `ipfs://${img.cid}`,
      properties: { files: [{ uri: `ipfs://${img.cid}`, type: "image/png" }], category: "image" },
    }
    const m = await ipfsAdd(new TextEncoder().encode(canonical(meta)), `${c.name.toLowerCase()}-collection.json`, "application/json")
    ipfs[`${c.name}Collection`] = { image: img.cid, metadata: m.cid }
    catMeta[id] = `ipfs://${m.cid}`
  }
  const certMeta = {
    name: "Naturre Tree Certificates",
    symbol: "NTREE",
    description: `Naturre Tree Certificate collection. A certificate records a tree registration verified by two Nature Heroes. It does not by itself confer carbon credits, financial returns, DAO voting rights, or ownership of land or of the tree.${cluster !== "localnet" ? " DEVNET TEST COLLECTION." : " LOCALNET TEST COLLECTION."}`,
  }
  const cm = await ipfsAdd(new TextEncoder().encode(canonical(certMeta)), "tree-certificates-collection.json", "application/json")
  ipfs.treeCertificateCollection = { metadata: cm.cid }

  // ── naturre_clan ──
  const clanConfig = P.clanConfigPda(clan.programId)
  accts.clanConfig = clanConfig.toBase58()
  if (!(await connection.getAccountInfo(clanConfig))) {
    sigs.initializeClan = await clan.methods
      .initializeClan({
        configAuthority: deployer.publicKey, feeAuthority: deployer.publicKey, moderationAuthority: deployer.publicKey,
        pauseAuthority: deployer.publicKey, attestor, maxTotalSupply: 4444,
      })
      .accountsPartial({ superAdmin: deployer.publicKey, config: clanConfig, programData: P.programDataPda(clan.programId) })
      .rpc()
  }
  const cats = [
    { categoryId: 1, name: "Terra", symbol: "NTRA", guardianTitle: "Guardian of the Earth" },
    { categoryId: 2, name: "Sylvia", symbol: "NSYL", guardianTitle: "Guardian of the Forest" },
  ]
  for (const c of cats) {
    const pda = P.clanCategoryPda(clan.programId, c.categoryId)
    accts[`category${c.name}`] = pda.toBase58()
    if (await connection.getAccountInfo(pda)) continue
    sigs[`initCategory${c.name}`] = await clan.methods
      .initCategory({ ...c, maxSupply: 2222, collectionUri: catMeta[c.categoryId], enabled: true })
      .accountsPartial({ configAuthority: deployer.publicKey, config: clanConfig, category: pda })
      .rpc()
  }

  // ── naturre ──
  const protocolConfig = P.protocolConfigPda(naturre.programId)
  accts.protocolConfig = protocolConfig.toBase58()
  if (!(await connection.getAccountInfo(protocolConfig))) {
    sigs.initializeProtocol = await naturre.methods
      .initializeProtocol({
        verifierManager: deployer.publicKey, lifecycleAuthority: deployer.publicKey, pauseAuthority: deployer.publicKey,
        feeAuthority: deployer.publicKey, attestor, requiredApprovals: 2, requireClanMembership: true,
      })
      .accountsPartial({ superAdmin: deployer.publicKey, protocolConfig, programData: P.programDataPda(naturre.programId) })
      .rpc()
  }
  const cfg = await naturre.account.protocolConfig.fetch(protocolConfig)
  const treeCollection = (cfg as any).treeCollection as PublicKey | null
  if (!treeCollection || treeCollection.equals(PublicKey.default)) {
    const coll = keypairFile("tree-collection")
    sigs.initializeTreeCollection = await naturre.methods
      .initializeTreeCollection("Naturre Tree Certificates", `ipfs://${cm.cid}`)
      .accountsPartial({ superAdmin: deployer.publicKey, protocolConfig, collection: coll.publicKey, mplCoreProgram: MPL_CORE })
      .signers([coll])
      .rpc()
    accts.treeCollection = coll.publicKey.toBase58()
  } else accts.treeCollection = treeCollection.toBase58()

  const endBal = await connection.getBalance(deployer.publicKey)
  report.deployerLamports = { before: startBal, after: endBal, spent: startBal - endBal }
  const after = await naturre.account.protocolConfig.fetch(protocolConfig)
  const clanCfg = await clan.account.clanConfig.fetch(clanConfig)
  report.verified = {
    requiredApprovals: after.requiredApprovals,
    requireClanMembership: after.requireClanMembership,
    certificateFeeMode: (after as any).certificateFeeMode,
    clanFeeMode: Object.keys((clanCfg as any).fee.mode)[0],
    clanMaxTotalSupply: clanCfg.maxTotalSupply,
  }
  const file = path.join(outDir, "deployment.json")
  const prev = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}
  writeFileSync(file, JSON.stringify({ ...prev, init: report }, null, 2))
  console.log(JSON.stringify(report, null, 2))
}

main().catch((e) => {
  console.error(e?.logs ?? "", e)
  process.exit(1)
})
