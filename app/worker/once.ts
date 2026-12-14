import { me, type Env } from "./env"
import { now } from "./util"

const WEEK = 7 * 24 * 60 * 60 * 1000

/**
 * Run a write once per request id (per person). A repeat returns what the first run returned, so a phone that
 * resends after a lost reply or a reload can't file a note twice. Without an id it just runs.
 * A run that throws gives its claim back, so a retry can go through.
 */
export async function once<T>(env: Env, clientId: unknown, run: () => Promise<T>): Promise<T> {
  const cid = typeof clientId === "string" ? clientId.trim().slice(0, 64) : ""
  if (!cid) return run()
  const t = now()
  const claim = await env.DB.prepare(`INSERT OR IGNORE INTO client_sends (person, client_id, created_at) VALUES (?, ?, ?)`).bind(me(env), cid, t).run()
  if (!claim.meta.changes) {
    const row = await env.DB.prepare(`SELECT result FROM client_sends WHERE person = ? AND client_id = ?`).bind(me(env), cid).first<{ result: string | null }>()
    return (row?.result ? JSON.parse(row.result) : { ok: true, duplicate: true }) as T
  }
  try {
    const result = await run()
    await env.DB.prepare(`UPDATE client_sends SET result = ? WHERE person = ? AND client_id = ?`).bind(JSON.stringify(result ?? null), me(env), cid).run()
    if (Math.random() < 0.02) await env.DB.prepare(`DELETE FROM client_sends WHERE created_at < ?`).bind(t - WEEK).run()
    return result
  } catch (e) {
    await env.DB.prepare(`DELETE FROM client_sends WHERE person = ? AND client_id = ?`).bind(me(env), cid).run().catch(() => {})
    throw e
  }
}
