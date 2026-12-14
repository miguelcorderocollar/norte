export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  /** Private R2 bucket for images on notes, comments, cards and answers (#91). Only this Worker reads or writes it. */
  ATTACHMENTS?: R2Bucket
  /** Kill switch for uploads: anything but "true" refuses them. Viewing keeps working. */
  ATTACHMENTS_ENABLED?: string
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
  /**
   * Who this request acts for (#88). Not a binding: the API, the MCP route and the scheduler each set it on
   * their own copy of the env. Every query that reads or writes someone's data goes through `me(env)`.
   */
  VIEWER?: Viewer
}

/**
 * The person a request acts for. `person` is the key on their rows: 'me' for whoever set Norte up (all data
 * from before #88), the user id for everyone else. `userId` is null only in local dev without a session.
 */
export type Viewer = { person: string; userId: string | null }

/** The legacy owner's person key: the first user, and local dev without a session. */
export const OWNER_PERSON = "me"

/** The person this request acts for. Throws when none was set, so a missed path fails instead of leaking data. */
export function me(env: Env): string {
  const p = env.VIEWER?.person
  if (!p) throw new Error("No signed-in person for this request.")
  return p
}

/** The env for one person: a copy, never the shared bindings object. */
export const asPerson = (env: Env, viewer: Viewer): Env => ({ ...env, VIEWER: viewer })

export const isDev = (env: Env) => env.DEV_MODE === "true"
