import { PublicKey } from "@solana/web3.js"

/** Explicit cluster selection. Never defaults to mainnet. */
export type SolanaCluster = "localnet" | "devnet" | "mainnet-beta"

const CLUSTER_DEFAULT_RPC: Record<SolanaCluster, string | undefined> = {
  localnet: "http://127.0.0.1:8899",
  devnet: "https://api.devnet.solana.com",
  "mainnet-beta": undefined, // must be configured explicitly
}

export function getCluster(): SolanaCluster {
  const raw = (process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "localnet").trim()
  if (raw === "localnet" || raw === "devnet" || raw === "mainnet-beta") return raw
  throw new Error(`Invalid NEXT_PUBLIC_SOLANA_CLUSTER: ${raw}`)
}

export function getRpcUrl(): string {
  const cluster = getCluster()
  const url = process.env.NEXT_PUBLIC_SOLANA_RPC_URL || CLUSTER_DEFAULT_RPC[cluster]
  if (!url) throw new Error(`NEXT_PUBLIC_SOLANA_RPC_URL must be set for cluster ${cluster}`)
  return url
}

export const DEFAULT_NATURRE_PROGRAM_ID = "E6wG3g53YnSuzgzrpJF9zFXFGh7dhraSGejKpRQETjUp"
export const DEFAULT_CLAN_PROGRAM_ID = "JYRtGkdzKyGPnUmepVXK2F4QtAWSsjHvFS2CZnJuwrJ"
export const MPL_CORE_PROGRAM_ID = new PublicKey("CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d")
export const PYTH_RECEIVER_PROGRAM_ID = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ")

export function getNaturreProgramId(): PublicKey {
  return new PublicKey(process.env.NEXT_PUBLIC_NATURRE_PROGRAM_ID || DEFAULT_NATURRE_PROGRAM_ID)
}
export function getClanProgramId(): PublicKey {
  return new PublicKey(process.env.NEXT_PUBLIC_CLAN_PROGRAM_ID || DEFAULT_CLAN_PROGRAM_ID)
}

export function explorerUrl(kind: "tx" | "address", value: string): string {
  const cluster = getCluster()
  const base = `https://explorer.solana.com/${kind}/${value}`
  if (cluster === "mainnet-beta") return base
  if (cluster === "devnet") return `${base}?cluster=devnet`
  return `${base}?cluster=custom&customUrl=${encodeURIComponent(getRpcUrl())}`
}
