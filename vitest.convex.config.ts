import { defineConfig } from "vitest/config"
import path from "path"

/** Convex backend tests (convex-test, in-memory backend running the real functions). */
export default defineConfig({
  test: {
    environment: "edge-runtime",
    include: ["test/convex/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
    alias: { "@": path.resolve(__dirname, "./") },
  },
})
