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
    // Convex backend tests run in edge-runtime via vitest.convex.config.ts.
    exclude: ["test/convex/**", "node_modules/**"],
    alias: {
      "@": path.resolve(__dirname, "./"),
    },
  },
})
