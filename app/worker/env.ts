export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  DEV_MODE: string
  DEV_MCP_TOKEN?: string
  OPENROUTER_API_KEY?: string
  VAPID_PUBLIC_KEY?: string
  VAPID_PRIVATE_JWK?: string
  VAPID_SUBJECT: string
  ACCESS_TEAM_DOMAIN: string
  ACCESS_AUD: string
}

export const PERSON = "me"

export const isDev = (env: Env) => env.DEV_MODE === "true"
