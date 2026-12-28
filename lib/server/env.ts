import "./guard"
import { PublicKey } from "@solana/web3.js"

/**
 * Server configuration with validation. Secrets are read only on the server
 * (lib/server/guard.ts throws in a browser). Missing optional providers DISABLE the
 * related feature; they never fall back to mocks that pretend to work.
 */

export type ServerEnv = {
  convexUrl: string
  serverSecret: string
  /** HMAC key that turns an account or tree into its fixed NFT address (lib/server/core.ts). */
  assetSeedSecret: string
  /** Signs every mint and pays for status updates. Users pay for their own mints. */
  mintAuthoritySecretKey: string | null
  cluster: "localnet" | "devnet" | "mainnet-beta"
  rpcUrl: string
  /** Host (no scheme) allowed as Origin for cookie-authenticated requests, e.g. naturre.xyz. */
  appDomain: string | null
  ipfs:
    | { provider: "pinata"; jwt: string; gateway: string }
    | { provider: "kubo"; apiUrl: string; gateway: string }
    | { provider: "disabled" }
  /** Wallet that receives the mint fee. Minting is closed until it is set. */
  treasury: string | null
  /** Where the SOL/USD price account is read (always Mainnet, read-only). */
  priceRpcUrl: string
  artworkMaxPerUserPerDay: number
  clanArtReviewRequired: boolean
}

export class ConfigError extends Error {}

function req(name: string, minLen = 1): string {
  const v = process.env[name]
  if (!v || v.length < minLen) throw new ConfigError(`${name} is not configured`)
  return v
}

function address(name: string): string | null {
  const v = process.env[name]
  if (!v) return null
  try {
    return new PublicKey(v).toBase58()
  } catch {
    throw new ConfigError(`${name} is not a valid Solana address`)
  }
}

let cached: ServerEnv | null = null

export function serverEnv(): ServerEnv {
  if (cached) return cached
  const cluster = (process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? "localnet") as ServerEnv["cluster"]
  if (!["localnet", "devnet", "mainnet-beta"].includes(cluster)) throw new ConfigError("NEXT_PUBLIC_SOLANA_CLUSTER is invalid")
  if (cluster === "mainnet-beta" && process.env.NATURRE_ALLOW_MAINNET !== "true") {
    throw new ConfigError("mainnet-beta requires NATURRE_ALLOW_MAINNET=true (see docs/NATURRE_BLOCKCHAIN_INTEGRATION_GUIDE.md)")
  }
  const rpcUrl =
    process.env.SOLANA_RPC_URL ??
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL ??
    (cluster === "localnet" ? "http://127.0.0.1:8899" : cluster === "devnet" ? "https://api.devnet.solana.com" : "")
  if (!rpcUrl) throw new ConfigError("SOLANA_RPC_URL is required for mainnet-beta")

  const pinataJwt = process.env.PINATA_JWT
  cached = {
    convexUrl: req("NEXT_PUBLIC_CONVEX_URL"),
    serverSecret: req("NATURRE_SERVER_SECRET", 32),
    assetSeedSecret: req("ASSET_SEED_SECRET", 32),
    mintAuthoritySecretKey: process.env.MINT_AUTHORITY_SECRET_KEY || null,
    cluster,
    rpcUrl,
    appDomain: process.env.NATURRE_APP_DOMAIN?.replace(/^https?:\/\//, "").replace(/\/.*$/, "") || null,
    ipfs: pinataJwt
      ? { provider: "pinata", jwt: pinataJwt, gateway: process.env.PINATA_GATEWAY ?? "https://gateway.pinata.cloud" }
      : process.env.IPFS_PROVIDER === "kubo"
        ? {
            provider: "kubo",
            apiUrl: process.env.KUBO_API_URL ?? "http://127.0.0.1:5001",
            gateway: process.env.IPFS_PUBLIC_GATEWAY ?? "https://ipfs.io",
          }
        : { provider: "disabled" },
    treasury: address("MINT_FEE_TREASURY"),
    priceRpcUrl: process.env.PRICE_RPC_URL || (cluster === "mainnet-beta" ? rpcUrl : "https://api.mainnet-beta.solana.com"),
    artworkMaxPerUserPerDay: Number(process.env.ARTWORK_MAX_PER_USER_PER_DAY ?? 3),
    clanArtReviewRequired: process.env.CLAN_ART_REVIEW_REQUIRED !== "false",
  }
  return cached
}

/** For tests. */
export function resetServerEnv() {
  cached = null
}
