import { DEFAULT_SETTINGS, type Settings } from "@shared/model"
import { PERSON, type Env } from "./env"
import { base64url, now, parseJson, sha256Hex } from "./util"

export async function getSettings(env: Env): Promise<Settings> {
  const r = await env.DB.prepare(`SELECT data FROM settings WHERE person = ?`).bind(PERSON).first<{ data: string }>()
  return { ...DEFAULT_SETTINGS, ...parseJson<Partial<Settings>>(r?.data, {}) }
}

export async function saveSettings(env: Env, patch: Partial<Settings>) {
  const next = { ...(await getSettings(env)), ...patch }
  await env.DB.prepare(
    `INSERT INTO settings (person, data) VALUES (?, ?) ON CONFLICT(person) DO UPDATE SET data = excluded.data`,
  )
    .bind(PERSON, JSON.stringify(next))
    .run()
  return next
}

// ---------- agent tokens ----------

export type TokenInfo = { id: number; name: string; createdAt: number; lastUsedAt: number | null; revokedAt: number | null }

export async function listTokens(env: Env): Promise<TokenInfo[]> {
  const { results } = await env.DB.prepare(`SELECT * FROM tokens WHERE person = ? ORDER BY created_at DESC`).bind(PERSON).all()
  return results.map((r) => ({
    id: r.id as number,
    name: r.name as string,
    createdAt: r.created_at as number,
    lastUsedAt: (r.last_used_at as number) ?? null,
    revokedAt: (r.revoked_at as number) ?? null,
  }))
}

/** Creates a token for one machine. The plain token is returned once and only its hash is stored. */
export async function createToken(env: Env, name: string) {
  const token = `norte_${base64url(crypto.getRandomValues(new Uint8Array(24)))}`
  await env.DB.prepare(`INSERT INTO tokens (person, name, token_hash, created_at) VALUES (?, ?, ?, ?)`)
    .bind(PERSON, name.trim() || "agent", await sha256Hex(token), now())
    .run()
  return token
}

export async function revokeToken(env: Env, id: number) {
  await env.DB.prepare(`UPDATE tokens SET revoked_at = ? WHERE id = ? AND person = ?`).bind(now(), id, PERSON).run()
}

/** Returns the machine name for a valid token, or null. */
export async function verifyToken(env: Env, token: string): Promise<string | null> {
  if (env.DEV_MODE === "true" && env.DEV_MCP_TOKEN && token === env.DEV_MCP_TOKEN) return "dev"
  const r = await env.DB.prepare(`SELECT id, name FROM tokens WHERE token_hash = ? AND revoked_at IS NULL`)
    .bind(await sha256Hex(token))
    .first<{ id: number; name: string }>()
  if (!r) return null
  await env.DB.prepare(`UPDATE tokens SET last_used_at = ? WHERE id = ?`).bind(now(), r.id).run()
  return r.name
}
