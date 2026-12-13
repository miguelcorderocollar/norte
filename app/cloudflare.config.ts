import { bindings, defineConfig, triggers } from "cf/config"

// Norte runs as one Worker: the web app (static assets), the API, the MCP endpoint and the scheduler.
export default defineConfig({
  worker: {
    name: "norte",
    compatibilityDate: "2026-11-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./worker/index.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/mcp", "/mcp/*"],
    },
    // Every 15 minutes: apply defaults to expired cards and send digests that are due.
    triggers: [triggers.scheduled({ schedule: "*/15 * * * *" })],
    env: {
      // D1 database. Provisioned automatically on first deploy if it doesn't exist.
      DB: bindings.d1({ name: "norte" }),
      VAPID_SUBJECT: bindings.text("mailto:norte@example.com"),
      // Secrets: set in .dev.vars locally, and as Worker secrets in production (docs/RUNNING.md).
      DEV_MODE: bindings.secret(),
      DEV_MCP_TOKEN: bindings.secret(),
      OPENROUTER_API_KEY: bindings.secret(),
      VAPID_PUBLIC_KEY: bindings.secret(),
      VAPID_PRIVATE_JWK: bindings.secret(),
      ACCESS_TEAM_DOMAIN: bindings.secret(),
      ACCESS_AUD: bindings.secret(),
    },
  },
})
