/**
 * Validates server configuration without printing secret values.
 *   npm run check:env
 * Exits non-zero if required settings are missing or unsafe.
 */
import { ConfigError, serverEnv } from "../lib/server/env"
import { loadAttestor } from "../lib/server/identity"

function main() {
  try {
    const env = serverEnv()
    const report: Record<string, string> = {
      cluster: env.cluster,
      rpcUrl: env.rpcUrl,
      convexUrl: env.convexUrl,
      serverSecret: "set",
      accountHashPepper: "set",
      ipfs: env.ipfs.provider,
      imageGeneration: env.imageGen.provider,
      clanArtReviewRequired: String(env.clanArtReviewRequired),
    }
    try {
      report.attestor = loadAttestor(env.attestorSecretKey).publicKey.toBase58()
    } catch (e) {
      report.attestor = `NOT CONFIGURED (${(e as Error).message})`
    }
    report.indexerSyncSecret = (process.env.INDEXER_SYNC_SECRET?.length ?? 0) >= 32 ? "set" : "NOT SET (indexer and sync fail closed)"
    console.table(report)
    if (env.cluster === "mainnet-beta") console.warn("WARNING: mainnet-beta selected. See docs/mainnet-prerequisites.md.")
  } catch (e) {
    console.error(e instanceof ConfigError ? `Config error: ${e.message}` : e)
    process.exit(1)
  }
}
main()
