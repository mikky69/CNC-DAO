import { PublicKey } from "@solana/web3.js"

/**
 * Converts Anchor-decoded event data into the plain JSON payload convention
 * expected by convex/sync.ts:
 *   camelCase keys · PublicKey → base58 · byte arrays → lowercase hex ·
 *   BN → decimal string · enum {variant:{}} → "snake_case" · None → null
 */
const camel = (k: string) => k.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase())
const snake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`).replace(/^_/, "")

const isByteArray = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length > 0 && v.every((x) => Number.isInteger(x) && x >= 0 && x <= 255)

function isEnumObject(v: any): boolean {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false
  const keys = Object.keys(v)
  return keys.length === 1 && v[keys[0]] && typeof v[keys[0]] === "object" && Object.keys(v[keys[0]]).length === 0
}

export function normalize(v: any): any {
  if (v === null || v === undefined) return null
  if (v instanceof PublicKey) return v.toBase58()
  if (typeof v?.toBase58 === "function" && typeof v?.toBuffer === "function") return v.toBase58()
  if (typeof v === "bigint") return v.toString()
  if (v && typeof v === "object" && typeof v.toArrayLike === "function" && typeof v.toString === "function") return v.toString(10) // BN
  if (v instanceof Uint8Array) return Buffer.from(v).toString("hex")
  if (isByteArray(v) && v.length >= 8) return Buffer.from(v).toString("hex")
  if (Array.isArray(v)) return v.map(normalize)
  if (isEnumObject(v)) return snake(Object.keys(v)[0])
  if (typeof v === "object") {
    const out: Record<string, any> = {}
    for (const [k, val] of Object.entries(v)) out[camel(k)] = normalize(val)
    return out
  }
  return v
}
