/**
 * Deterministic, collision-resistant identifiers (documented in docs/certificate-nft.md).
 * Pure functions usable in browser and server.
 */
import { sha256 } from "@noble/hashes/sha256"

const te = new TextEncoder()

/** Tree ID = sha256("naturre:tree:v1:" + canonical tree UUID). */
export function treeIdBytes(treeUuid: string): Uint8Array {
  if (!/^[0-9a-f-]{36}$/i.test(treeUuid)) throw new Error("tree UUID expected")
  return sha256(te.encode(`naturre:tree:v1:${treeUuid.toLowerCase()}`))
}

/** Evidence hash = sha256 over the canonical evidence manifest (sorted file hashes). */
export function evidenceHash(fileSha256Hex: string[]): Uint8Array {
  const sorted = [...fileSha256Hex].map((h) => h.toLowerCase()).sort()
  return sha256(te.encode(`naturre:evidence:v1:${sorted.join(",")}`))
}

/** Location commitment = sha256(lat|lng|salt): verifiable later, not reversible without the salt. */
export function locationCommitment(lat: number, lng: number, saltHex: string): Uint8Array {
  return sha256(te.encode(`naturre:location:v1:${lat.toFixed(7)}|${lng.toFixed(7)}|${saltHex}`))
}

export function caseRefBytes(caseRef: string): Uint8Array {
  return sha256(te.encode(`naturre:case:v1:${caseRef}`))
}
