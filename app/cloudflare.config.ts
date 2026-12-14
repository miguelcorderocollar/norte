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
      runWorkerFirst: ["/api/*", "/mcp", "/mcp/*", "/.well-known/*"],
    },
    // Every 15 minutes: apply defaults to expired cards and send digests that are due.
    triggers: [triggers.scheduled({ schedule: "*/15 * * * *" })],
    env: {
      // D1 database. Provisioned automatically on first deploy if it doesn't exist.
      DB: bindings.d1({ name: "norte" }),
      // Images on notes, comments, cards and answers (#91). A private bucket: only this Worker reads or writes it.
      // Local dev simulates it. Caps that keep it free live in worker/attachments-quota.ts (docs/RUNNING.md, "Cost guard").
      ATTACHMENTS: bindings.r2({ name: "norte-attachments" }),
      // Kill switch: anything but "true" turns uploads off at once (viewing keeps working). Change it here and deploy.
      ATTACHMENTS_ENABLED: bindings.text("true"),
      VAPID_SUBJECT: bindings.text("mailto:norte@example.com"),
      // Sign-in. Only these GitHub accounts may sign in; magic links only go to ALLOWED_EMAILS.
      ALLOWED_GITHUB: bindings.text("miguelcorderocollar"),
      EMAIL_FROM: bindings.text("Norte <norte@cancha.miguelcorderocollar.com>"),
      // Secrets: set in .dev.vars locally, and as Worker secrets in production (docs/RUNNING.md).
      DEV_MODE: bindings.secret(),
      DEV_MCP_TOKEN: bindings.secret(),
      OPENROUTER_API_KEY: bindings.secret(),
      OPENAI_API_KEY: bindings.secret(),
      VAPID_PUBLIC_KEY: bindings.secret(),
      VAPID_PRIVATE_JWK: bindings.secret(),
      BETTER_AUTH_SECRET: bindings.secret(),
      GITHUB_CLIENT_ID: bindings.secret(),
      GITHUB_CLIENT_SECRET: bindings.secret(),
      ALLOWED_EMAILS: bindings.secret(),
      RESEND_API_KEY: bindings.secret(),
    },
  },
})
