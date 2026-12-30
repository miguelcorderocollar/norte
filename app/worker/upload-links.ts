import { effectiveScopes, verifyConnection } from "./connections"
import { asPerson, isDev, me, type Env } from "./env"
import { tokenById } from "./settings"
import { base64url, now, sha256Hex } from "./util"

/**
 * One-time upload links (#262). An agent signed in over MCP can't hand its access token to a shell, so it asks
 * for a link (`upload_link`) and sends the file with it. The link only replaces the credential on
 * `POST /api/attachments`: every size, type and cost check there still runs.
 *
 * The token sits in the link's fragment (`…/api/attachments#nup_…`), which HTTP clients never send, and travels
 * in the Authorization header. So it can't end up in a request log. Never log it; only its hash is stored.
 */

export const LINK_TTL_MS = 10 * 60 * 1000
/** Links one person's agents may ask for in an hour. Each is one D1 write. */
export const LINKS_PER_HOUR = 60
const HOUR = 3600 * 1000

const PREFIX = "nup_"
const TOKEN = /^nup_[A-Za-z0-9_-]{43}$/

/** What asked for the link: an OAuth app of a user, or an agent key. Neither: the local dev key. */
export type Grant = { userId?: string; clientId?: string; keyId?: number }

export const isUploadToken = (token: string) => token.startsWith(PREFIX)

/** New link tokens for this person and app, or null when the hour's limit doesn't leave room for all of them. */
export async function createUploadLinks(env: Env, grant: Grant, scopes: ReadonlySet<string>, count: number, t = now()): Promise<string[] | null> {
  const tokens = Array.from({ length: count }, () => PREFIX + base64url(crypto.getRandomValues(new Uint8Array(32))))
  const hashes = await Promise.all(tokens.map(sha256Hex))
  // One statement, so agents asking at the same time can't pass the limit together.
  const r = await env.DB.prepare(
    `INSERT INTO upload_links (token_hash, person, user_id, client_id, key_id, scopes, created_at, expires_at)
     SELECT value, ?1, ?2, ?3, ?4, ?5, ?6, ?7 FROM json_each(?8)
      WHERE (SELECT COUNT(*) FROM upload_links WHERE person = ?1 AND created_at > ?9) + ?10 <= ?11`,
  )
    .bind(me(env), grant.userId ?? null, grant.clientId ?? null, grant.keyId ?? null, [...scopes].join(" "), t, t + LINK_TTL_MS, JSON.stringify(hashes), t - HOUR, count, LINKS_PER_HOUR)
    .run()
  return r.meta.changes ? tokens : null
}

/**
 * Use a link up and say who it acts for, or null: unknown, used, expired, or its app, key or person is gone.
 * The one UPDATE is what makes it single use: of two requests at once, only one gets the row back. It runs before
 * the body is read, so a refused upload uses the link up too. Access is checked as it stands now, not when it was asked for.
 */
export async function redeemUploadLink(env: Env, token: string, t = now()): Promise<{ env: Env; name: string; scopes: ReadonlySet<string> } | null> {
  if (!TOKEN.test(token)) return null
  const link = await env.DB.prepare(
    `UPDATE upload_links SET used_at = ?1 WHERE token_hash = ?2 AND used_at IS NULL AND expires_at > ?1 RETURNING person, user_id, client_id, key_id, scopes`,
  )
    .bind(t, await sha256Hex(token))
    .first<{ person: string; user_id: string | null; client_id: string | null; key_id: number | null; scopes: string }>()
  if (!link) return null
  if (link.client_id && link.user_id) {
    const conn = await verifyConnection(env, link.client_id, link.user_id)
    if (!conn || conn.person !== link.person) return null
    return { env: asPerson(env, { person: conn.person, userId: link.user_id }), name: conn.name, scopes: effectiveScopes(link.scopes, conn.scopes) }
  }
  const key = link.key_id !== null ? await tokenById(env, link.key_id) : isDev(env) ? { name: "dev", person: link.person } : null
  if (!key || key.person !== link.person) return null
  return { env: asPerson(env, { person: key.person, userId: null }), name: key.name, scopes: new Set(link.scopes.split(" ")) }
}

/** Scheduler clean-up. A link is dead after 10 minutes; its row is kept for the hourly limit. */
export async function sweepUploadLinks(env: Env, t = now()) {
  return (await env.DB.prepare(`DELETE FROM upload_links WHERE created_at <= ?`).bind(t - HOUR).run()).meta.changes ?? 0
}
