// @vitest-environment node
import { describe, expect, it } from "vitest"
import { BN, BorshCoder } from "@coral-xyz/anchor"
import { Keypair, PublicKey } from "@solana/web3.js"
import clanIdl from "@/lib/solana/idl/naturre_clan.json"
import naturreIdl from "@/lib/solana/idl/naturre.json"
import { normalize } from "@/server/indexer/normalize"
import { NaturreLogParser } from "@/server/indexer/parser"
import { NaturreIndexer } from "@/server/indexer/indexer"
import { MemorySink } from "@/server/indexer/sink"
import { coreAssetOwner } from "@/server/indexer/reconciler"

const NATURRE = new PublicKey((naturreIdl as any).address)
const CLAN = new PublicKey((clanIdl as any).address)
const parser = () =>
  new NaturreLogParser([
    { program: "naturre_clan", programId: CLAN, idl: clanIdl },
    { program: "naturre", programId: NATURRE, idl: naturreIdl },
  ])

function eventLog(idl: any, name: string, data: Record<string, unknown>) {
  const coder = new BorshCoder(idl)
  const disc = Buffer.from(idl.events.find((e: any) => e.name === name).discriminator)
  return `Program data: ${Buffer.concat([disc, coder.types.encode(name, data)]).toString("base64")}`
}
const wrap = (programId: PublicKey, lines: string[]) => [`Program ${programId.toBase58()} invoke [1]`, ...lines, `Program ${programId.toBase58()} success`]

const pk = () => Keypair.generate().publicKey
const bytes = (b: number) => Array(32).fill(b)

describe("normalize", () => {
  it("produces the sync payload convention", () => {
    const k = pk()
    expect(
      normalize({ tree_pda: k, certificate_number: new BN(7), tree_id: bytes(171), new_status: { atRisk: {} }, replaces: null, approvers: [k, k], tier: 2 }),
    ).toEqual({ treePda: k.toBase58(), certificateNumber: "7", treeId: "ab".repeat(32), newStatus: "at_risk", replaces: null, approvers: [k.toBase58(), k.toBase58()], tier: 2 })
  })
})

describe("NaturreLogParser", () => {
  it("decodes events for both programmes and attributes them correctly", () => {
    const membership = pk()
    const logs = [
      ...wrap(CLAN, [eventLog(clanIdl, "MembershipRegistered", { membership, account_hash: bytes(1), category_id: 1, serial: 3, wallet: pk(), timestamp: new BN(1) })]),
      ...wrap(NATURRE, [eventLog(naturreIdl, "ProtocolPauseToggled", { admin: pk(), is_paused: true, timestamp: new BN(2) })]),
    ]
    const events = parser().parse(logs)
    expect(events.map((e) => [e.program, e.name])).toEqual([
      ["naturre_clan", "MembershipRegistered"],
      ["naturre", "ProtocolPauseToggled"],
    ])
    expect(events[0].data).toMatchObject({ membership: membership.toBase58(), accountHash: "01".repeat(32), categoryId: 1, serial: 3 })
    expect(new Set(events.map((e) => e.eventIndex)).size).toBe(2)
  })

  it("ignores spoofed 'Program data' lines emitted under another programme", () => {
    const stranger = pk()
    const logs = wrap(stranger, [eventLog(naturreIdl, "ProtocolPauseToggled", { admin: pk(), is_paused: true, timestamp: new BN(2) })])
    expect(parser().parse(logs)).toEqual([])
  })
})

/** Fake RPC with newest-first signature pages, like getSignaturesForAddress. */
function fakeConnection(txs: { signature: string; slot: number; err?: unknown; logs: string[]; program: PublicKey }[]) {
  const calls: any[] = []
  return {
    calls,
    getSignaturesForAddress: async (address: PublicKey, opts: { before?: string; until?: string; limit?: number }) => {
      calls.push(opts)
      const list = txs.filter((t) => t.program.equals(address)).sort((a, b) => b.slot - a.slot)
      let start = opts.before ? list.findIndex((t) => t.signature === opts.before) + 1 : 0
      const out = []
      for (let i = start; i < list.length && out.length < (opts.limit ?? 1000); i++) {
        if (list[i].signature === opts.until) break
        out.push({ signature: list[i].signature, slot: list[i].slot, err: list[i].err ?? null, blockTime: 1_700_000_000 })
      }
      return out as any
    },
    getTransaction: async (sig: string) => {
      const t = txs.find((x) => x.signature === sig)!
      return { slot: t.slot, blockTime: 1_700_000_000, meta: { err: t.err ?? null, logMessages: t.logs } } as any
    },
  }
}

const pauseTx = (i: number, extra: Partial<{ err: unknown }> = {}) => ({
  signature: `sig${i}`,
  slot: 100 + i,
  program: NATURRE,
  logs: wrap(NATURRE, [eventLog(naturreIdl, "ProtocolPauseToggled", { admin: pk(), is_paused: i % 2 === 0, timestamp: new BN(i) })]),
  ...extra,
})

describe("NaturreIndexer", () => {
  it("paginates, processes oldest-first, skips failed tx and checkpoints", async () => {
    const txs = Array.from({ length: 7 }, (_, i) => pauseTx(i, i === 3 ? { err: { InstructionError: [0, "Custom"] } } : {}))
    const conn = fakeConnection(txs)
    const sink = new MemorySink()
    const ix = new NaturreIndexer({ connection: conn as any, sink, parser: parser(), programs: [{ program: "naturre", programId: NATURRE }], pageSize: 3 })
    const stats = await ix.runOnce()
    expect(stats).toMatchObject({ events: 6, failedTx: 1, errors: 0 })
    expect(sink.events.map((e) => e.signature)).toEqual(["sig0", "sig1", "sig2", "sig4", "sig5", "sig6"])
    expect(conn.calls.filter((c) => c.before).length).toBeGreaterThan(0) // used pagination
    expect(sink.checkpoints.get(ix.checkpointKey("naturre"))).toMatchObject({ lastSignature: "sig6", lastSlot: 106 })
  })

  it("resumes after the checkpoint and is idempotent on replay", async () => {
    const txs = [pauseTx(0), pauseTx(1)]
    const conn = fakeConnection(txs)
    const sink = new MemorySink()
    const ix = new NaturreIndexer({ connection: conn as any, sink, parser: parser(), programs: [{ program: "naturre", programId: NATURRE }] })
    await ix.runOnce()
    txs.push(pauseTx(2))
    const second = await ix.runOnce()
    expect(second.events).toBe(1)
    expect(sink.events.map((e) => e.signature)).toEqual(["sig0", "sig1", "sig2"])
    // Simulated lost checkpoint: everything is replayed but deduped.
    sink.checkpoints.clear()
    const replay = await ix.runOnce()
    expect(replay).toMatchObject({ events: 0, duplicates: 3 })
  })

  it("halts at a transaction the sink rejects, records the error, and retries it later", async () => {
    const txs = [pauseTx(0), pauseTx(1), pauseTx(2)]
    const conn = fakeConnection(txs)
    const sink = new MemorySink()
    let reject = true
    sink.failOn = () => reject && sink.events.length === 1
    const ix = new NaturreIndexer({ connection: conn as any, sink, parser: parser(), programs: [{ program: "naturre", programId: NATURRE }] })
    const first = await ix.runOnce()
    expect(first.errors).toBe(1)
    expect(sink.errors[0]).toMatchObject({ signature: "sig1", eventName: "ProtocolPauseToggled" })
    expect(sink.checkpoints.get(ix.checkpointKey("naturre"))?.lastSignature).toBe("sig0")
    reject = false
    await ix.runOnce()
    expect(sink.events.map((e) => e.signature)).toEqual(["sig0", "sig1", "sig2"])
  })

  it("defaults to finalized commitment", () => {
    const ix = new NaturreIndexer({ connection: {} as any, sink: new MemorySink(), parser: parser(), programs: [] })
    expect(ix.checkpointKey("naturre")).toContain("finalized")
  })
})

describe("ownership", () => {
  it("reads the owner from a Metaplex Core AssetV1 account", () => {
    const owner = pk()
    const data = Buffer.concat([Buffer.from([1]), owner.toBuffer(), Buffer.alloc(40)])
    expect(coreAssetOwner(data)).toBe(owner.toBase58())
    expect(coreAssetOwner(Buffer.concat([Buffer.from([5]), owner.toBuffer()]))).toBeNull()
  })
})
