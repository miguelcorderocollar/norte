import { resolve } from "node:path"
import { defineConfig } from "vitest/config"

// Separate from vite.config.ts so tests don't start the Cloudflare dev runtime.
export default defineConfig({
  resolve: { alias: { "@": resolve(import.meta.dirname, "./src"), "@shared": resolve(import.meta.dirname, "./shared") } },
  test: { include: ["shared/**/*.test.ts", "worker/**/*.test.ts", "src/**/*.test.ts"] },
})
