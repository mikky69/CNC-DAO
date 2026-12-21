import { defineConfig } from "vitest/config";
import path from "path";

// Anchor localnet tests share one validator and run sequentially in a single file order.
export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    testTimeout: 180000,
    hookTimeout: 180000,
    include: ["tests/anchor/**/*.test.ts"],
    fileParallelism: false,
    sequence: { concurrent: false },
    alias: { "@": path.resolve(__dirname, "./") },
  },
});
