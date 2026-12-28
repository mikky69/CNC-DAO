/**
 * Validates server configuration without printing secret values.
 *   npm run check:env
 * Exits non-zero if required settings are missing or unsafe.
 */
import { ConfigError, serverEnv } from "../lib/server/env"
import { loadMintAuthority } from "../lib/server/identity"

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
    if (env.cluster === "mainnet-beta") console.warn("WARNING: mainnet-beta selected. See docs/mainnet-prerequisites.md.")
  } catch (e) {
    console.error(e instanceof ConfigError ? `Config error: ${e.message}` : e)
    process.exit(1)
  }
}
main()
