import { defineConfig } from "vitest/config"
import path from "path"

/** Real transactions on a local validator running the real Metaplex Core program. */
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/chain/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 90_000,
    alias: { "@": path.resolve(__dirname, "./") },
  },
})
