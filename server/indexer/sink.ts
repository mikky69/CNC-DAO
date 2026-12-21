import { ConvexHttpClient } from "convex/browser"
import { api } from "../../convex/_generated/api"
import type { ProgramName } from "./parser"

/** Where indexed data goes. ConvexSink in production; MemorySink in tests. */
export interface IndexerSink {
  applyEvent(e: { program: ProgramName; name: string; signature: string; eventIndex: number; slot: number; blockTime: number; data: any }): Promise<string>
  getCheckpoint(key: string): Promise<{ lastSlot: number; lastSignature?: string; processedEventsCount: number } | null>
  saveCheckpoint(c: { key: string; lastSlot: number; lastSignature?: string; processedEventsCount: number }): Promise<void>
  recordError(e: { signature: string; slot?: number; eventName: string; errorMessage: string; rawEvent: string }): Promise<void>
  applySnapshot(s: { kind: "tree" | "certificate" | "membership" | "category"; address: string; slot: number; data: any }): Promise<string>
  recordOwnership(o: { asset: string; owner: string; slot: number }): Promise<boolean>
  listCertificateAssets(): Promise<{ asset: string; currentHolder: string | null }[]>
}

export class ConvexSink implements IndexerSink {
  private client: ConvexHttpClient
  constructor(convexUrl: string, private syncSecret: string) {
    if (!syncSecret || syncSecret.length < 32) throw new Error("INDEXER_SYNC_SECRET (>= 32 chars) is required")
    this.client = new ConvexHttpClient(convexUrl)
  }
  async applyEvent(e: Parameters<IndexerSink["applyEvent"]>[0]) {
    return (await this.client.mutation(api.sync.applyEvent, { syncSecret: this.syncSecret, ...e })).result
  }
  async getCheckpoint(key: string) {
    const row = await this.client.query(api.sync.getCheckpoint, { syncSecret: this.syncSecret, key })
    return row ? { lastSlot: row.lastSlot, lastSignature: row.lastSignature, processedEventsCount: row.processedEventsCount } : null
  }
  async saveCheckpoint(c: Parameters<IndexerSink["saveCheckpoint"]>[0]) {
    await this.client.mutation(api.sync.saveCheckpoint, { syncSecret: this.syncSecret, ...c })
  }
  async recordError(e: Parameters<IndexerSink["recordError"]>[0]) {
    await this.client.mutation(api.sync.recordError, { syncSecret: this.syncSecret, ...e })
  }
  async applySnapshot(s: Parameters<IndexerSink["applySnapshot"]>[0]) {
    return (await this.client.mutation(api.sync.applySnapshot, { syncSecret: this.syncSecret, ...s })).result
  }
  async recordOwnership(o: Parameters<IndexerSink["recordOwnership"]>[0]) {
    return (await this.client.mutation(api.sync.recordOwnership, { syncSecret: this.syncSecret, ...o })).changed
  }
  async listCertificateAssets() {
    return this.client.query(api.sync.listCertificateAssets, { syncSecret: this.syncSecret })
  }
}

/** In-memory sink for tests and dry runs. */
export class MemorySink implements IndexerSink {
  events: Parameters<IndexerSink["applyEvent"]>[0][] = []
  seen = new Set<string>()
  checkpoints = new Map<string, { lastSlot: number; lastSignature?: string; processedEventsCount: number }>()
  errors: Parameters<IndexerSink["recordError"]>[0][] = []
  snapshots: Parameters<IndexerSink["applySnapshot"]>[0][] = []
  owners = new Map<string, string>()
  failOn?: (name: string) => boolean
  async applyEvent(e: Parameters<IndexerSink["applyEvent"]>[0]) {
    if (this.failOn?.(e.name)) throw new Error(`sink rejected ${e.name}`)
    const key = `${e.signature}:${e.eventIndex}`
    if (this.seen.has(key)) return "duplicate"
    this.seen.add(key)
    this.events.push(e)
    return "applied"
  }
  async getCheckpoint(key: string) { return this.checkpoints.get(key) ?? null }
  async saveCheckpoint(c: Parameters<IndexerSink["saveCheckpoint"]>[0]) {
    const prev = this.checkpoints.get(c.key)
    if (!prev || prev.lastSlot <= c.lastSlot) this.checkpoints.set(c.key, c)
  }
  async recordError(e: Parameters<IndexerSink["recordError"]>[0]) { this.errors.push(e) }
  async applySnapshot(s: Parameters<IndexerSink["applySnapshot"]>[0]) { this.snapshots.push(s); return "patched" }
  async recordOwnership(o: Parameters<IndexerSink["recordOwnership"]>[0]) {
    const changed = this.owners.get(o.asset) !== o.owner
    this.owners.set(o.asset, o.owner)
    return changed
  }
  async listCertificateAssets() { return [...this.owners.keys()].map((asset) => ({ asset, currentHolder: this.owners.get(asset) ?? null })) }
}
