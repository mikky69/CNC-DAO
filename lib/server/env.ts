import "./guard"

/**
 * Server configuration with validation. Secrets are read only on the server
 * (lib/server/guard.ts throws in a browser). Missing optional providers DISABLE the
 * related feature; they never fall back to mocks that pretend to work.
 */

export type ServerEnv = {
  convexUrl: string
  serverSecret: string
  accountHashPepper: string
  attestorSecretKey: string | null
  cluster: "localnet" | "devnet" | "mainnet-beta"
  rpcUrl: string
  /** Host (no scheme) allowed as Origin for cookie-authenticated requests, e.g. naturre.xyz. */
  appDomain: string | null
  ipfs:
    | { provider: "pinata"; jwt: string; gateway: string }
    | { provider: "kubo"; apiUrl: string; gateway: string }
    | { provider: "disabled" }
  imageGen:
    | { provider: "openai"; apiKey: string; model: string; maxPerUserPerDay: number; costEstimateUsd: number }
    | { provider: "template"; model: string; maxPerUserPerDay: number; costEstimateUsd: number }
    | { provider: "disabled" }
  clanArtReviewRequired: boolean
}

export class ConfigError extends Error {}

function req(name: string, minLen = 1): string {
  const v = process.env[name]
  if (!v || v.length < minLen) throw new ConfigError(`${name} is not configured`)
  return v
}

let cached: ServerEnv | null = null

export function serverEnv(): ServerEnv {
  if (cached) return cached
  const cluster = (process.env.NEXT_PUBLIC_SOLANA_CLUSTER ?? "localnet") as ServerEnv["cluster"]
  if (!["localnet", "devnet", "mainnet-beta"].includes(cluster)) throw new ConfigError("NEXT_PUBLIC_SOLANA_CLUSTER is invalid")
  if (cluster === "mainnet-beta" && process.env.NATURRE_ALLOW_MAINNET !== "true") {
    throw new ConfigError("mainnet-beta requires NATURRE_ALLOW_MAINNET=true (see docs/mainnet-prerequisites.md)")
  }
  const rpcUrl =
    process.env.SOLANA_RPC_URL ??
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL ??
    (cluster === "localnet" ? "http://127.0.0.1:8899" : cluster === "devnet" ? "https://api.devnet.solana.com" : "")
  if (!rpcUrl) throw new ConfigError("SOLANA_RPC_URL is required for mainnet-beta")

  const pinataJwt = process.env.PINATA_JWT
  const openaiKey = process.env.OPENAI_API_KEY
  cached = {
    convexUrl: req("NEXT_PUBLIC_CONVEX_URL"),
    serverSecret: req("NATURRE_SERVER_SECRET", 32),
    accountHashPepper: req("ACCOUNT_HASH_PEPPER", 32),
    attestorSecretKey: process.env.ATTESTOR_SECRET_KEY ?? null,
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
    imageGen:
      process.env.IMAGE_PROVIDER === "openai" && openaiKey
        ? {
            provider: "openai",
            apiKey: openaiKey,
            model: process.env.IMAGE_MODEL ?? "gpt-image-1",
            maxPerUserPerDay: Number(process.env.IMAGE_MAX_PER_USER_PER_DAY ?? 3),
            costEstimateUsd: Number(process.env.IMAGE_COST_ESTIMATE_USD ?? 0.17),
          }
        : process.env.IMAGE_PROVIDER === "template"
          ? {
              provider: "template",
              model: "naturre-template-variation-v1",
              maxPerUserPerDay: Number(process.env.IMAGE_MAX_PER_USER_PER_DAY ?? 3),
              costEstimateUsd: 0,
            }
          : { provider: "disabled" },
    clanArtReviewRequired: process.env.CLAN_ART_REVIEW_REQUIRED !== "false",
  }
  return cached
}

/** For tests. */
export function resetServerEnv() {
  cached = null
}
