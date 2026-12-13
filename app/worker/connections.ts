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

export async function listConnections(env: Env): Promise<Connection[]> {
  const { results } = await env.DB.prepare(
    `SELECT c.clientId AS id, o.name AS name, o.uri AS uri, c.scopes AS scopes, c.createdAt AS createdAt, u.last_used_at AS lastUsedAt
       FROM oauthConsent c
       JOIN oauthClient o ON o.clientId = c.clientId
       LEFT JOIN mcp_client_use u ON u.client_id = c.clientId
      ORDER BY COALESCE(u.last_used_at, 0) DESC, c.createdAt DESC`,
  ).all<Record<string, unknown>>()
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

/** Takes an app's access away: consent, tokens and refresh tokens. The registered client stays, so it can ask again. */
export async function revokeConnection(env: Env, clientId: string): Promise<boolean> {
  const [consents] = await env.DB.batch([
    env.DB.prepare(`DELETE FROM oauthConsent WHERE clientId = ?`).bind(clientId),
    env.DB.prepare(`DELETE FROM oauthAccessToken WHERE clientId = ?`).bind(clientId),
    env.DB.prepare(`DELETE FROM oauthRefreshToken WHERE clientId = ?`).bind(clientId),
    env.DB.prepare(`DELETE FROM mcp_client_use WHERE client_id = ?`).bind(clientId),
  ])
  return (consents.meta.changes ?? 0) > 0
}

/**
 * Is this token's app still connected? Returns the app's name, or null once the person revoked it
 * (or the user is gone). Also records "last used", at most once a minute.
 */
export async function verifyConnection(env: Env, clientId: string, userId: string): Promise<string | null> {
  const r = await env.DB.prepare(
    `SELECT o.name AS name FROM oauthConsent c
       JOIN oauthClient o ON o.clientId = c.clientId
       JOIN "user" u ON u.id = c.userId
      WHERE c.clientId = ? AND c.userId = ? AND COALESCE(o.disabled, 0) = 0 LIMIT 1`,
  )
    .bind(clientId, userId)
    .first<{ name: string | null }>()
  if (!r) return null
  const t = now()
  await env.DB.prepare(
    `INSERT INTO mcp_client_use (client_id, last_used_at) VALUES (?, ?)
     ON CONFLICT(client_id) DO UPDATE SET last_used_at = excluded.last_used_at WHERE last_used_at < ?`,
  )
    .bind(clientId, t, t - TOUCH_EVERY_MS)
    .run()
  return r.name?.trim() || "An app"
}

/**
 * Clients that registered themselves but were never approved only fill the table.
 * Registration is open (that's how Claude.ai and ChatGPT connect), so the scheduler sweeps them after a day.
 */
export async function sweepUnusedClients(env: Env): Promise<number> {
  const cutoff = new Date(now() - 24 * 60 * 60 * 1000).toISOString()
  const r = await env.DB.prepare(
    `DELETE FROM oauthClient
      WHERE clientId NOT IN (SELECT clientId FROM oauthConsent)
        AND clientId NOT IN (SELECT clientId FROM oauthRefreshToken)
        AND (createdAt IS NULL OR createdAt < ?)`,
  )
    .bind(cutoff)
    .run()
  return r.meta.changes ?? 0
}
