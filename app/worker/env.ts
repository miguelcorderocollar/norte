export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  DEV_MODE: string
  DEV_MCP_TOKEN?: string
  OPENROUTER_API_KEY?: string
  /** "true" lets /api/dev/backfill-titles run outside dev mode. Leave unset. */
  TITLE_BACKFILL?: string
  /** Voice calls: only ever used here to mint short-lived client secrets. */
  OPENAI_API_KEY?: string
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_JWK?: string
  VAPID_SUBJECT: string
  /** Sign-in (Better Auth). */
  BETTER_AUTH_SECRET: string
  BETTER_AUTH_URL?: string
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
  /** GitHub logins allowed to sign in, comma-separated. */
  ALLOWED_GITHUB: string
  /** Emails allowed to sign in by magic link, comma-separated. */
  ALLOWED_EMAILS?: string
  /** Optional secret: admins' emails, comma-separated. Unset, the first person who signed in is admin (worker/admin.ts). */
  ADMINS?: string
  RESEND_API_KEY?: string
  EMAIL_FROM: string
}

export const PERSON = "me"

export const isDev = (env: Env) => env.DEV_MODE === "true"
