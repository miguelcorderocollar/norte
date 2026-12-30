import type { Connection } from "@shared/model"
import type { Env } from "./env"
import { now, parseJson } from "./util"

/**
 * Apps connected with OAuth (#85). Better Auth owns the tables: a connection is the person's
 * `oauthConsent` row for a client. Revoking deletes the consent and every token of that client,
 * and the MCP route checks the consent on every call, so a revoked app stops at once, even with
 * an access token that hasn't expired yet.
 */

/** Better Auth stores dates as ISO strings or numbers, and lists as JSON or space-separated text. */
const ms = (v: unknown) => (typeof v === "number" ? v : v ? new Date(String(v)).getTime() || 0 : 0)
const list = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.map(String)
  const s = String(v ?? "").trim()
  if (s.startsWith("[")) return parseJson<string[]>(s, [])
  return s.split(/[\s,]+/).filter(Boolean)
}

/** How often "last used" is written. A busy agent shouldn't cost a D1 write per tool call. */
const TOUCH_EVERY_MS = 60_000

/** The signed-in person's user id; null only in local dev without a session, which sees every connection as before. */
const userOf = (env: Env) => env.VIEWER?.userId ?? null

export async function listConnections(env: Env): Promise<Connection[]> {
  const user = userOf(env)
  const { results } = await env.DB.prepare(
    `SELECT c.clientId AS id, o.name AS name, o.uri AS uri, c.scopes AS scopes, c.createdAt AS createdAt, u.last_used_at AS lastUsedAt
       FROM oauthConsent c
       JOIN oauthClient o ON o.clientId = c.clientId
       LEFT JOIN mcp_client_use u ON u.client_id = c.clientId
      WHERE ? IS NULL OR c.userId = ?
      ORDER BY COALESCE(u.last_used_at, 0) DESC, c.createdAt DESC`,
  )
    .bind(user, user)
    .all<Record<string, unknown>>()
  // One row per app, in case a client was approved twice.
  const seen = new Set<string>()
  const out: Connection[] = []
  for (const r of results) {
    const id = String(r.id)
    if (seen.has(id)) continue
    seen.add(id)
    out.push({
      id,
      name: (r.name as string | null)?.trim() || "An app",
      uri: (r.uri as string | null) || null,
      scopes: list(r.scopes),
      connectedAt: ms(r.createdAt),
      lastUsedAt: (r.lastUsedAt as number | null) ?? null,
    })
  }
  return out
}

/**
 * Takes an app's access away: consent, tokens and refresh tokens. The registered client stays, so it can ask again.
 * Only the signed-in person's own: someone else who connected the same app keeps it (#88).
 */
export async function revokeConnection(env: Env, clientId: string): Promise<boolean> {
  const user = userOf(env)
  const mine = `AND (? IS NULL OR userId = ?)`
  // The consent first: a client id that isn't this person's changes nothing else.
  const consents = await env.DB.prepare(`DELETE FROM oauthConsent WHERE clientId = ? ${mine}`).bind(clientId, user, user).run()
  if (!(consents.meta.changes ?? 0)) return false
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM oauthAccessToken WHERE clientId = ? ${mine}`).bind(clientId, user, user),
    env.DB.prepare(`DELETE FROM oauthRefreshToken WHERE clientId = ? ${mine}`).bind(clientId, user, user),
    // Its unused upload links too (#262), so connecting again within minutes doesn't bring them back.
    env.DB.prepare(`DELETE FROM upload_links WHERE client_id = ? AND (? IS NULL OR user_id = ?)`).bind(clientId, user, user),
    // Keep a row, so the clean-up of never-approved clients knows this one was real. Last used starts over.
    env.DB.prepare(
      `INSERT INTO mcp_client_use (client_id, last_used_at, revoked_at) SELECT clientId, NULL, ? FROM oauthClient WHERE clientId = ?
       ON CONFLICT(client_id) DO UPDATE SET last_used_at = NULL, revoked_at = excluded.revoked_at`,
    ).bind(now(), clientId),
  ])
  return true
}

/**
 * What a call may do: only scopes that are both in the token and in the consent as it stands now.
 * A token minted before the user reconnected with fewer scopes keeps its old claim, so the claim alone isn't enough.
 */
export function effectiveScopes(tokenScope: unknown, consentScopes: readonly string[]): Set<string> {
  const granted = new Set(consentScopes)
  return new Set(String(tokenScope ?? "").split(/\s+/).filter((s) => s && granted.has(s)))
}

/**
 * Is this token's app still connected? Returns the app's name and the scopes the user granted it now,
 * or null once they revoked it (or the user is gone). Also records "last used", at most once a minute.
 */
export async function verifyConnection(env: Env, clientId: string, userId: string): Promise<{ name: string; scopes: string[]; person: string } | null> {
  const r = await env.DB.prepare(
    `SELECT o.name AS name, c.scopes AS scopes, COALESCE(pp.person, u.id) AS person FROM oauthConsent c
       JOIN oauthClient o ON o.clientId = c.clientId
       JOIN "user" u ON u.id = c.userId
       LEFT JOIN people pp ON pp.user_id = u.id
      WHERE c.clientId = ? AND c.userId = ? AND COALESCE(o.disabled, 0) = 0 LIMIT 1`,
  )
    .bind(clientId, userId)
    .first<{ name: string | null; scopes: unknown; person: string }>()
  if (!r) return null
  const t = now()
  await env.DB.prepare(
    `INSERT INTO mcp_client_use (client_id, last_used_at) VALUES (?, ?)
     ON CONFLICT(client_id) DO UPDATE SET last_used_at = excluded.last_used_at WHERE last_used_at IS NULL OR last_used_at < ?`,
  )
    .bind(clientId, t, t - TOUCH_EVERY_MS)
    .run()
  return { name: r.name?.trim() || "An app", scopes: list(r.scopes), person: r.person }
}

/** Ever approved: The user consented, it holds a refresh token, or it has a `mcp_client_use` row (first call or revoke). */
const APPROVED = `(EXISTS (SELECT 1 FROM oauthConsent WHERE clientId = o.clientId)
  OR EXISTS (SELECT 1 FROM oauthRefreshToken WHERE clientId = o.clientId)
  OR EXISTS (SELECT 1 FROM mcp_client_use WHERE client_id = o.clientId))`

/**
 * Registration is open and each one is a D1 write, so a script could spend the free plan's daily writes (#116).
 * Past this many unapproved clients from the last 24 hours, registration refuses until the sweep clears them.
 * Claude.ai, Claude Code and ChatGPT register once per connection, so normal use stays far below it.
 */
export const MAX_UNAPPROVED_CLIENTS = 200

/** Exported for the query-plan test. */
export const RECENT_UNAPPROVED_SQL = `SELECT COUNT(*) AS n FROM (SELECT 1 FROM oauthClient o WHERE o.createdAt >= ? AND NOT ${APPROVED} LIMIT ?)`

/**
 * Whether one more client may register. It reads at most `MAX_UNAPPROVED_CLIENTS` entries of the `createdAt`
 * index (0022), each with three indexed lookups, so the check stays cheap even under a flood.
 */
export async function registrationOpen(env: Env): Promise<boolean> {
  const since = new Date(now() - 24 * 60 * 60 * 1000).toISOString()
  const r = await env.DB.prepare(RECENT_UNAPPROVED_SQL)
    .bind(since, MAX_UNAPPROVED_CLIENTS)
    .first<{ n: number }>()
  return (r?.n ?? 0) < MAX_UNAPPROVED_CLIENTS
}

/**
 * Clients that registered themselves but were never approved only fill the table.
 * Registration is open (that's how Claude.ai and ChatGPT connect), so the scheduler sweeps them after a day.
 * An app that was ever approved has a `mcp_client_use` row (made on its first call or its revoke), so a
 * revoked app keeps its registration and can ask again.
 */
export async function sweepUnusedClients(env: Env): Promise<number> {
  const cutoff = new Date(now() - 24 * 60 * 60 * 1000).toISOString()
  const r = await env.DB.prepare(
    `DELETE FROM oauthClient
      WHERE clientId NOT IN (SELECT clientId FROM oauthConsent)
        AND clientId NOT IN (SELECT clientId FROM oauthRefreshToken)
        AND clientId NOT IN (SELECT client_id FROM mcp_client_use)
        AND (createdAt IS NULL OR createdAt < ?)`,
  )
    .bind(cutoff)
    .run()
  return r.meta.changes ?? 0
}
