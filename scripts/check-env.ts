/**
 * Validates server configuration without printing secret values.
 *   npm run check:env
 * Exits non-zero if required settings are missing or unsafe.
 */
import { ConfigError, serverEnv } from "../lib/server/env"
import { loadMintAuthority } from "../lib/server/identity"

/** Public addresses of the Devnet mint authority and test treasury. They must never be used on Mainnet. */
const DEVNET_WALLETS = ["CtQAgkRjTivtfstVKp4ejw8CZoraV2X5xdwW1wuVxtdy", "9xZbSoTptYcjZ1Ngx9rRjjpJ6Jue25zYHuQqLzLYUGxC"]

function main() {
  try {
    const env = serverEnv()
    const report: Record<string, string> = {
      cluster: env.cluster,
      rpcUrl: env.rpcUrl,
      convexUrl: env.convexUrl,
      serverSecret: "set",
      assetSeedSecret: "set",
      ipfs: env.ipfs.provider,
      treasury: env.treasury ?? "NOT SET (minting is closed)",
      clanArtReviewRequired: String(env.clanArtReviewRequired),
    }
    try {
      report.mintAuthority = loadMintAuthority(env.mintAuthoritySecretKey).publicKey.toBase58()
    } catch (e) {
      report.mintAuthority = `NOT CONFIGURED (${(e as Error).message})`
    }
    console.table(report)
    if (env.cluster === "mainnet-beta") {
      const problems = [
        env.ipfs.provider !== "pinata" && "storage must be hosted (PINATA_JWT): a badge's file link can never be changed",
        !env.treasury && "MINT_FEE_TREASURY is not set",
        env.treasury && env.treasury === report.mintAuthority && "the treasury and the mint authority must be different wallets",
        [env.treasury, report.mintAuthority].some((a) => a && DEVNET_WALLETS.includes(a)) && "a Devnet test wallet is configured",
        /devnet|testnet|127\.0\.0\.1|localhost/.test(`${env.rpcUrl} ${process.env.NEXT_PUBLIC_SOLANA_RPC_URL}`) && "an RPC address does not point at Mainnet",
      ].filter(Boolean)
      if (problems.length) throw new ConfigError(`not ready for Mainnet:\n- ${problems.join("\n- ")}`)
      console.warn("Mainnet configuration: real SOL. See docs/NATURRE_BLOCKCHAIN_INTEGRATION_GUIDE.md.")
    }
  } catch (e) {
    console.error(e instanceof ConfigError ? `Config error: ${e.message}` : e)
    process.exit(1)
  }
}
main()
