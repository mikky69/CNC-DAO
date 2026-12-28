import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"
import path from "path"

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.{test,spec}.{ts,tsx}"],
    // Convex and Metaplex Core tests have their own configs (test:convex, test:chain).
    exclude: ["test/convex/**", "test/chain/**", "node_modules/**"],
    alias: {
      "@": path.resolve(__dirname, "./"),
    },
  },
})
