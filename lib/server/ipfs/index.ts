import "../guard"
import { sha256 } from "@noble/hashes/sha256"
import type { ServerEnv } from "../env"

export type UploadResult = { cid: string; uri: string; sha256: string; size: number; provider: string }

export interface IpfsProvider {
  readonly name: string
  readonly enabled: boolean
  uploadFile(bytes: Uint8Array, fileName: string, contentType: string): Promise<UploadResult>
  uploadJson(value: unknown, name: string): Promise<UploadResult>
  /** Confirms the content is retrievable and matches the hash we uploaded. */
  verify(cid: string, expectedSha256: string): Promise<boolean>
}

export class IpfsDisabledError extends Error {
  constructor() {
    super("IPFS is not configured (set PINATA_JWT, or IPFS_PROVIDER=kubo with a running IPFS node). No metadata can be published.")
  }
}

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex")
const CID_RE = /^(baf[a-z2-7]{50,}|Qm[1-9A-HJ-NP-Za-km-z]{44})$/

/** Canonical JSON (sorted keys) so identical metadata always hashes the same. */
export function canonicalJson(value: unknown): string {
  const sort = (v: any): any =>
    Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v
  return JSON.stringify(sort(value))
}

export class DisabledIpfsProvider implements IpfsProvider {
  readonly name = "disabled"
  readonly enabled = false
  async uploadFile(): Promise<UploadResult> { throw new IpfsDisabledError() }
  async uploadJson(): Promise<UploadResult> { throw new IpfsDisabledError() }
  async verify(): Promise<boolean> { return false }
}

export class PinataProvider implements IpfsProvider {
  readonly name = "pinata"
  readonly enabled = true
  constructor(private jwt: string, private gateway: string, private fetchImpl: typeof fetch = fetch) {}

  private async pin(bytes: Uint8Array, fileName: string, contentType: string): Promise<UploadResult> {
    const form = new FormData()
    form.append("file", new Blob([bytes as unknown as ArrayBuffer], { type: contentType }), fileName)
    form.append("pinataMetadata", JSON.stringify({ name: fileName }))
    form.append("pinataOptions", JSON.stringify({ cidVersion: 1 }))
    const res = await this.fetchImpl("https://api.pinata.cloud/pinning/pinFileToIPFS", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.jwt}` },
      body: form,
    })
    if (!res.ok) throw new Error(`Pinata upload failed (${res.status})`)
    const body = (await res.json()) as { IpfsHash?: string }
    if (!body.IpfsHash || !CID_RE.test(body.IpfsHash)) throw new Error("Pinata returned an invalid CID")
    return { cid: body.IpfsHash, uri: `ipfs://${body.IpfsHash}`, sha256: hex(sha256(bytes)), size: bytes.length, provider: this.name }
  }

  uploadFile(bytes: Uint8Array, fileName: string, contentType: string) {
    return this.pin(bytes, fileName, contentType)
  }

  uploadJson(value: unknown, name: string) {
    return this.pin(new TextEncoder().encode(canonicalJson(value)), `${name}.json`, "application/json")
  }

  async verify(cid: string, expectedSha256: string): Promise<boolean> {
    const res = await this.fetchImpl(`${this.gateway.replace(/\/$/, "")}/ipfs/${cid}`)
    if (!res.ok) return false
    const bytes = new Uint8Array(await res.arrayBuffer())
    return hex(sha256(bytes)) === expectedSha256
  }
}

/**
 * A self-hosted IPFS (Kubo) node via its RPC API. Free and account-less.
 * Content is pinned on THIS node only: it is retrievable through public
 * gateways only while the node is online and reachable, so it is suitable for
 * Devnet testing, not as permanent production storage (see docs/NATURRE_BLOCKCHAIN_INTEGRATION_GUIDE.md).
 */
export class KuboProvider implements IpfsProvider {
  readonly name = "kubo"
  readonly enabled = true
  constructor(private apiUrl: string, private fetchImpl: typeof fetch = fetch) {}

  private api(path: string) {
    return `${this.apiUrl.replace(/\/$/, "")}/api/v0/${path}`
  }

  private async add(bytes: Uint8Array, fileName: string, contentType: string): Promise<UploadResult> {
    const form = new FormData()
    form.append("file", new Blob([bytes as unknown as ArrayBuffer], { type: contentType }), fileName)
    const res = await this.fetchImpl(this.api("add?cid-version=1&pin=true&raw-leaves=true"), { method: "POST", body: form })
    if (!res.ok) throw new Error(`IPFS node upload failed (${res.status})`)
    const body = (await res.json()) as { Hash?: string; Size?: string }
    if (!body.Hash || !CID_RE.test(body.Hash)) throw new Error("IPFS node returned an invalid CID")
    return { cid: body.Hash, uri: `ipfs://${body.Hash}`, sha256: hex(sha256(bytes)), size: bytes.length, provider: this.name }
  }

  uploadFile(bytes: Uint8Array, fileName: string, contentType: string) {
    return this.add(bytes, fileName, contentType)
  }

  uploadJson(value: unknown, name: string) {
    return this.add(new TextEncoder().encode(canonicalJson(value)), `${name}.json`, "application/json")
  }

  async verify(cid: string, expectedSha256: string): Promise<boolean> {
    if (!CID_RE.test(cid)) return false
    const res = await this.fetchImpl(this.api(`cat?arg=${cid}`), { method: "POST" })
    if (!res.ok) return false
    const bytes = new Uint8Array(await res.arrayBuffer())
    return hex(sha256(bytes)) === expectedSha256
  }
}

export function ipfsProvider(env: ServerEnv): IpfsProvider {
  if (env.ipfs.provider === "pinata") return new PinataProvider(env.ipfs.jwt, env.ipfs.gateway)
  if (env.ipfs.provider === "kubo") return new KuboProvider(env.ipfs.apiUrl)
  return new DisabledIpfsProvider()
}
