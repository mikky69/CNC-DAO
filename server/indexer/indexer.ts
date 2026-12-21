import type { Connection, Finality, PublicKey } from "@solana/web3.js"
import { NaturreLogParser, type ProgramName } from "./parser"
import type { IndexerSink } from "./sink"

export type IndexerOptions = {
  connection: Pick<Connection, "getSignaturesForAddress" | "getTransaction">
  sink: IndexerSink
  parser: NaturreLogParser
  /** Programme addresses to scan (both Naturre programmes). */
  programs: { program: ProgramName; programId: PublicKey }[]
  /** "finalized" by default: rows written to Convex should not roll back. */
  commitment?: Finality
  pageSize?: number
  log?: (msg: string) => void
}

export type RunStats = { transactions: number; events: number; duplicates: number; failedTx: number; errors: number }

/**
 * Signature-driven indexer.
 *
 * For each programme: page backwards through getSignaturesForAddress from the
 * newest signature until the stored checkpoint signature (pagination via
 * `before`), then process oldest → newest so state transitions apply in
 * order. A checkpoint is saved after every transaction; on restart the
 * indexer resumes exactly after the last processed signature. Convex
 * dedupes per (signature, eventIndex), so replays are harmless.
 */
export class NaturreIndexer {
  private commitment: Finality
  private pageSize: number
  private log: (m: string) => void

  constructor(private o: IndexerOptions) {
    this.commitment = o.commitment ?? "finalized"
    this.pageSize = Math.min(o.pageSize ?? 1000, 1000)
    this.log = o.log ?? (() => {})
  }

  checkpointKey(program: ProgramName) {
    return `naturre-indexer:${program}:${this.commitment}`
  }

  /** Collects unprocessed signatures newest-first, then returns them oldest-first. */
  async pendingSignatures(programId: PublicKey, until?: string) {
    const out: { signature: string; slot: number; err: unknown; blockTime?: number | null }[] = []
    let before: string | undefined
    for (;;) {
      const page = await this.o.connection.getSignaturesForAddress(programId, { before, until, limit: this.pageSize }, this.commitment)
      if (page.length === 0) break
      out.push(...page)
      if (page.length < this.pageSize) break
      before = page[page.length - 1].signature
    }
    return out.reverse()
  }

  async runOnce(): Promise<RunStats> {
    const stats: RunStats = { transactions: 0, events: 0, duplicates: 0, failedTx: 0, errors: 0 }
    // Programmes share transactions (e.g. certificate mint reads clan state);
    // dedupe signatures across programmes within one run.
    const seenThisRun = new Set<string>()
    for (const { program, programId } of this.o.programs) {
      const key = this.checkpointKey(program)
      const cp = await this.o.sink.getCheckpoint(key)
      let processed = cp?.processedEventsCount ?? 0
      const sigs = await this.pendingSignatures(programId, cp?.lastSignature)
      if (sigs.length) this.log(`[indexer] ${program}: ${sigs.length} new transaction(s)`)
      for (const s of sigs) {
        if (!seenThisRun.has(s.signature)) {
          seenThisRun.add(s.signature)
          if (s.err) {
            stats.failedTx++
          } else {
            const ok = await this.processSignature(s.signature, stats)
            if (!ok) {
              // Stop this programme at the failing transaction so it is retried next run.
              this.log(`[indexer] ${program}: halted at ${s.signature} (will retry)`)
              break
            }
            processed = stats.events + (cp?.processedEventsCount ?? 0)
          }
        }
        await this.o.sink.saveCheckpoint({ key, lastSlot: s.slot, lastSignature: s.signature, processedEventsCount: processed })
      }
    }
    return stats
  }

  /** Returns false if the transaction could not be applied (sink error). */
  async processSignature(signature: string, stats: RunStats): Promise<boolean> {
    const tx = await this.o.connection.getTransaction(signature, { commitment: this.commitment, maxSupportedTransactionVersion: 0 })
    if (!tx) return false // not yet visible at this commitment
    stats.transactions++
    if (tx.meta?.err) {
      stats.failedTx++
      return true
    }
    const events = this.o.parser.parse(tx.meta?.logMessages ?? [])
    for (const ev of events) {
      try {
        const result = await this.o.sink.applyEvent({
          program: ev.program,
          name: ev.name,
          signature,
          eventIndex: ev.eventIndex,
          slot: tx.slot,
          blockTime: tx.blockTime ?? Math.floor(Date.now() / 1000),
          data: ev.data,
        })
        if (result === "duplicate") stats.duplicates++
        else stats.events++
      } catch (e) {
        stats.errors++
        await this.o.sink
          .recordError({ signature, slot: tx.slot, eventName: ev.name, errorMessage: (e as Error).message, rawEvent: JSON.stringify(ev.data) })
          .catch(() => {})
        return false
      }
    }
    return true
  }
}
