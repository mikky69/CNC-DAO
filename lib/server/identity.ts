import "./guard"
import { Keypair } from "@solana/web3.js"
import bs58 from "bs58"
import { ConfigError } from "./env"

/** Loads the mint authority key (base58 secret key or JSON byte array). Server only. */
export function loadMintAuthority(secret: string | null): Keypair {
  if (!secret) throw new ConfigError("MINT_AUTHORITY_SECRET_KEY is not configured")
  const trimmed = secret.trim()
  const bytes = trimmed.startsWith("[") ? Uint8Array.from(JSON.parse(trimmed)) : bs58.decode(trimmed)
  if (bytes.length !== 64) throw new ConfigError("MINT_AUTHORITY_SECRET_KEY must be a 64-byte secret key")
  return Keypair.fromSecretKey(bytes)
}
