/**
 * Naturre indexer daemon.
 *
 *   npm run indexer             # poll loop (backfill + follow)
 *   npm run indexer:once        # single backfill pass, then exit
 *   npm run indexer:reconcile   # rebuild cache from account state + ownership
 *
 * Env: NEXT_PUBLIC_CONVEX_URL, INDEXER_SYNC_SECRET, SOLANA_RPC_URL (or
 * NEXT_PUBLIC_SOLANA_RPC_URL / cluster default), INDEXER_COMMITMENT
 * (finalized|confirmed, default finalized), INDEXER_POLL_INTERVAL_MS.
 */
import { AnchorProvider, Program } from "@coral-xyz/anchor"
import { Connection, PublicKey } from "@solana/web3.js"
import clanIdl from "../../lib/solana/idl/naturre_clan.json"
import naturreIdl from "../../lib/solana/idl/naturre.json"
import type { Naturre } from "../../lib/solana/idl/naturre"
import type { NaturreClan } from "../../lib/solana/idl/naturre_clan"
import { getClanProgramId, getNaturreProgramId, getRpcUrl } from "../../lib/solana/config"
import { NaturreIndexer } from "./indexer"
import { NaturreLogParser } from "./parser"
import { reconcile } from "./reconciler"
import { ConvexSink } from "./sink"

function readOnlyWallet() {
  return { publicKey: PublicKey.default, signTransaction: async () => { throw new Error("read-only") }, signAllTransactions: async () => { throw new Error("read-only") } } as any
}

export function buildFromEnv() {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL ?? process.env.CONVEX_URL
  if (!convexUrl) throw new Error("NEXT_PUBLIC_CONVEX_URL is required")
  const rpcUrl = process.env.SOLANA_RPC_URL ?? getRpcUrl()
  const commitment = (process.env.INDEXER_COMMITMENT ?? "finalized") as "finalized" | "confirmed"
  if (!["finalized", "confirmed"].includes(commitment)) throw new Error("INDEXER_COMMITMENT must be finalized or confirmed")
  const connection = new Connection(rpcUrl, commitment)
  const naturreId = getNaturreProgramId()
  const clanId = getClanProgramId()
  const sink = new ConvexSink(convexUrl, process.env.INDEXER_SYNC_SECRET ?? "")
  const parser = new NaturreLogParser([
    { program: "naturre_clan", programId: clanId, idl: clanIdl },
    { program: "naturre", programId: naturreId, idl: naturreIdl },
  ])
  const indexer = new NaturreIndexer({
    connection,
    sink,
    parser,
    commitment,
    programs: [
      // Clan first: certificate mints depend on memberships being indexed.
      { program: "naturre_clan", programId: clanId },
      { program: "naturre", programId: naturreId },
    ],
    log: console.log,
  })
  const provider = new AnchorProvider(connection, readOnlyWallet(), { commitment })
  const naturre = new Program<Naturre>({ ...(naturreIdl as any), address: naturreId.toBase58() } as Naturre, provider)
  const clan = new Program<NaturreClan>({ ...(clanIdl as any), address: clanId.toBase58() } as NaturreClan, provider)
  return { connection, sink, indexer, naturre, clan }
}

async function main() {
  const mode = process.argv[2] ?? "watch"
  const ctx = buildFromEnv()
  if (mode === "reconcile") {
    console.log(JSON.stringify(await reconcile(ctx), null, 2))
    return
  }
  if (mode === "once") {
    console.log(JSON.stringify(await ctx.indexer.runOnce()))
    return
  }
  const interval = Number(process.env.INDEXER_POLL_INTERVAL_MS ?? 10_000)
  let stop = false
  process.on("SIGINT", () => (stop = true))
  process.on("SIGTERM", () => (stop = true))
  while (!stop) {
    try {
      const s = await ctx.indexer.runOnce()
      if (s.transactions) console.log(`[indexer] ${JSON.stringify(s)}`)
    } catch (e) {
      console.error("[indexer] run failed:", (e as Error).message)
    }
    await new Promise((r) => setTimeout(r, interval))
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
