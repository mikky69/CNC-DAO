import "./guard"
import { hmac } from "@noble/hashes/hmac"
import { sha256 } from "@noble/hashes/sha256"
import { Keypair } from "@solana/web3.js"
import bs58 from "bs58"
import { ConfigError } from "./env"

/**
 * Account identity hash committed on-chain instead of any personal data:
 *   HMAC-SHA256(ACCOUNT_HASH_PEPPER, "naturre:account:v1:" + convexUserId)
 * Without the pepper the hash cannot be linked back to a user id.
 * Rotating the pepper breaks every existing on-chain identity: never rotate
 * it without a migration plan (docs/auth-and-identity.md).
 */
export function accountHash(pepper: string, userId: string): Uint8Array {
  if (!pepper || pepper.length < 32) throw new ConfigError("ACCOUNT_HASH_PEPPER too short")
  return hmac(sha256, new TextEncoder().encode(pepper), new TextEncoder().encode(`naturre:account:v1:${userId}`))
}

export const toHex = (b: Uint8Array) => Buffer.from(b).toString("hex")

/**
 * Loads the attestor key (base58 secret key or JSON byte array). The attestor
 * only co-signs transactions the server has validated; it holds no funds and
 * is never the fee payer. Rotate with set_role / set_authority on-chain.
 */
export function loadAttestor(secret: string | null): Keypair {
  if (!secret) throw new ConfigError("ATTESTOR_SECRET_KEY is not configured")
  const trimmed = secret.trim()
  const bytes = trimmed.startsWith("[") ? Uint8Array.from(JSON.parse(trimmed)) : bs58.decode(trimmed)
  if (bytes.length !== 64) throw new ConfigError("ATTESTOR_SECRET_KEY must be a 64-byte secret key")
  return Keypair.fromSecretKey(bytes)
}
