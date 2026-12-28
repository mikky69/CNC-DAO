/**
 * Keeps Convex in step with the chain: settles open mints and refunds, writes pending
 * status changes to their assets and refreshes certificate owners.
 *   npm run nft:reconcile            one pass
 *   npm run nft:reconcile -- watch   every 60 s
 */
import { convex } from "../lib/server/context"
import { serverEnv } from "../lib/server/env"
import { reconcile } from "../lib/server/mint"

async function main() {
  const env = serverEnv()
  const watch = process.argv[2] === "watch"
  for (;;) {
    try {
      const report = await reconcile(env, convex(env))
      console.log(new Date().toISOString(), JSON.stringify(report))
      if (!watch) process.exit(report.errors.length ? 1 : 0)
    } catch (e: any) {
      console.error(new Date().toISOString(), e.data ?? e.message)
      if (!watch) process.exit(1)
    }
    await new Promise((r) => setTimeout(r, 60_000))
  }
}
main()
