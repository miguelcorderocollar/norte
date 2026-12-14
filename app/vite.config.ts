import { copyFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"
import { cloudflare } from "@cloudflare/vite-plugin"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// Local dev needs .dev.vars (DEV_MODE, the dev MCP token). Make it from the example when it's missing, so a
// fresh checkout or worktree runs with no setup. Never in a build, and never overwrites one.
function ensureDevVars() {
  const devVars = resolve(import.meta.dirname, ".dev.vars")
  if (existsSync(devVars)) return
  copyFileSync(resolve(import.meta.dirname, ".dev.vars.example"), devVars)
  console.log("Created .dev.vars from .dev.vars.example (dev mode, no keys).")
}

export default defineConfig(({ command }) => {
  if (command === "serve") ensureDevVars()
  return {
    plugins: [react(), tailwindcss(), cloudflare()],
    resolve: {
      alias: {
        "@": resolve(import.meta.dirname, "./src"),
        "@shared": resolve(import.meta.dirname, "./shared"),
      },
    },
    build: {
      rolldownOptions: {
        output: {
          // Stable vendor chunks cache across deploys and keep the app chunk small.
          codeSplitting: {
            groups: [
              {
                name: "react",
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 30,
              },
              {
                name: "router",
                test: /node_modules[\\/]react-router/,
                priority: 20,
              },
              {
                name: "query",
                test: /node_modules[\\/]@tanstack[\\/]/,
                priority: 20,
              },
              {
                name: "base-ui",
                test: /node_modules[\\/]@base-ui[\\/]/,
                priority: 20,
              },
            ],
          },
        },
      },
    },
    server: {
      // Lets a phone reach the dev server over a tunnel (see docs/RUNNING.md).
      allowedHosts: [".trycloudflare.com"],
    },
  }
})
