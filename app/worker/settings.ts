import { HTTPException } from "hono/http-exception"
import { DEFAULT_SETTINGS, isTranscriptionModel, type Settings } from "@shared/model"
import { DEFAULT_VOICE_MODEL, isVoiceModel } from "@shared/voice"
import { me, OWNER_PERSON, type Env } from "./env"
import { base64url, now, parseJson, sha256Hex } from "./util"

export async function getSettings(env: Env): Promise<Settings> {
  const r = await env.DB.prepare(`SELECT data FROM settings WHERE person = ?`).bind(me(env)).first<{ data: string }>()
  return parseSettings(r?.data)
}

/** A person's settings from their stored JSON (or none), with defaults filled in. */
export function parseSettings(data: string | null | undefined): Settings {
  const s = { ...DEFAULT_SETTINGS, ...parseJson<Partial<Settings>>(data, {}) }
  // An old free-text value that isn't on the list falls back to the default.
  if (!isTranscriptionModel(s.transcriptionModel)) s.transcriptionModel = DEFAULT_SETTINGS.transcriptionModel
  if (!isVoiceModel(s.voiceModel)) s.voiceModel = DEFAULT_VOICE_MODEL
  return s
}

export async function saveSettings(env: Env, patch: Partial<Settings>) {
  if (patch.transcriptionModel !== undefined && !isTranscriptionModel(patch.transcriptionModel))
    throw new HTTPException(400, { message: "Pick one of the listed transcription models." })
  if (patch.voiceModel !== undefined && !isVoiceModel(patch.voiceModel))
    throw new HTTPException(400, { message: "Pick one of the listed call models." })
  const next = { ...(await getSettings(env)), ...patch }
  await env.DB.prepare(
    `INSERT INTO settings (person, data) VALUES (?, ?) ON CONFLICT(person) DO UPDATE SET data = excluded.data`,
  )
    .bind(me(env), JSON.stringify(next))
    .run()
  return next
}

// ---------- agent tokens ----------

export type TokenInfo = { id: number; name: string; createdAt: number; lastUsedAt: number | null; revokedAt: number | null }

export async function listTokens(env: Env): Promise<TokenInfo[]> {
  const { results } = await env.DB.prepare(`SELECT * FROM tokens WHERE person = ? ORDER BY created_at DESC`).bind(me(env)).all()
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
    .bind(me(env), name.trim() || "agent", await sha256Hex(token), now())
    .run()
  return token
}

export async function revokeToken(env: Env, id: number) {
  await env.DB.batch([
    env.DB.prepare(`UPDATE tokens SET revoked_at = ? WHERE id = ? AND person = ?`).bind(now(), id, me(env)),
    env.DB.prepare(`DELETE FROM upload_links WHERE key_id = ? AND person = ?`).bind(id, me(env)),
  ])
}

/** A key that still works, by its row id: for an upload link it asked for (#262). */
export const tokenById = (env: Env, id: number) =>
  env.DB.prepare(`SELECT name, person FROM tokens WHERE id = ? AND revoked_at IS NULL`).bind(id).first<{ name: string; person: string }>()

/** For a valid token: its row id (none for the dev key), the machine name and the person who made it (the key acts as them, #88). Else null. */
export async function verifyToken(env: Env, token: string, ctx?: { waitUntil(p: Promise<unknown>): void }): Promise<{ id?: number; name: string; person: string } | null> {
  if (env.DEV_MODE === "true" && env.DEV_MCP_TOKEN && token === env.DEV_MCP_TOKEN) return { name: "dev", person: OWNER_PERSON }
  const r = await env.DB.prepare(`SELECT id, name, person, last_used_at FROM tokens WHERE token_hash = ? AND revoked_at IS NULL`)
    .bind(await sha256Hex(token))
    .first<{ id: number; name: string; person: string; last_used_at: number | null }>()
  if (!r) return null
  // "Last used" only needs minute precision, so skip the write when it's fresh, and never make the call wait for it.
  const t = now()
  if (r.last_used_at == null || t - r.last_used_at > 60_000) {
    const write = env.DB.prepare(`UPDATE tokens SET last_used_at = ? WHERE id = ?`).bind(t, r.id).run()
    if (ctx) ctx.waitUntil(write.catch(() => undefined))
    else await write
  }
  return { id: r.id, name: r.name, person: r.person }
}
