/// <reference types="vite/client" />
import type { Env } from "./env"

// Migrations are bundled into the Worker and applied on first use, locally and in production.
// No CLI step is needed. Files run in name order; each runs once.
const files = import.meta.glob("../migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>

function statements(sql: string) {
  const out: string[] = []
  let cur: string[] = []
  let trigger = false
  for (const raw of sql.split("\n")) {
    const line = raw.replace(/--.*$/, "")
    if (!trigger && /^\s*CREATE\s+TRIGGER\b/i.test(line)) trigger = true
    cur.push(line)
    // A trigger body holds its own `;`, so it ends at a line that is just `END;`.
    const end = trigger ? /^\s*END\s*;\s*$/i.test(line) : /;\s*$/.test(line)
    if (end) {
      out.push(cur.join("\n").trim().replace(/;$/, ""))
      cur = []
      trigger = false
    }
  }
  out.push(cur.join("\n").trim())
  return out.filter(Boolean)
}

let ready: Promise<void> | null = null
let migrated = false

/** Once this isolate has migrated, later calls return at once (no promise to await on the hot path). */
export const isMigrated = () => migrated

export function ensureMigrated(env: Env) {
  ready ??= run(env).then(
    () => {
      migrated = true
    },
    (e) => {
      ready = null
      throw e
    },
  )
  return ready
}

/** Names of the migrations already applied. Each new isolate asks once, so the usual case is one query (#83). */
async function applied(env: Env) {
  const list = () => env.DB.prepare(`SELECT name FROM _norte_migrations`).all<{ name: string }>()
  try {
    return (await list()).results
  } catch {
    // A new database: no table yet.
    await env.DB.prepare(`CREATE TABLE IF NOT EXISTS _norte_migrations (name TEXT PRIMARY KEY, at INTEGER NOT NULL)`).run()
    return (await list()).results
  }
}

async function run(env: Env) {
  const done = new Set((await applied(env)).map((r) => r.name))
  for (const path of Object.keys(files).sort()) {
    const name = path.split("/").pop()!
    if (done.has(name)) continue
    const stmts = statements(files[path]).map((s) => env.DB.prepare(s))
    await env.DB.batch([...stmts, env.DB.prepare(`INSERT INTO _norte_migrations (name, at) VALUES (?, ?)`).bind(name, Date.now())])
  }
}
