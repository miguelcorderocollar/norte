/// <reference types="vite/client" />
import type { Env } from "./env"

// Migrations are bundled into the Worker and applied on first use, locally and in production.
// No CLI step is needed. Files run in name order; each runs once.
const files = import.meta.glob("../migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>

function statements(sql: string) {
  return sql
    .split("\n")
    .map((l) => l.replace(/--.*$/, ""))
    .join("\n")
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean)
}

let ready: Promise<void> | null = null

export function ensureMigrated(env: Env) {
  ready ??= run(env).catch((e) => {
    ready = null
    throw e
  })
  return ready
}

async function run(env: Env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS _norte_migrations (name TEXT PRIMARY KEY, at INTEGER NOT NULL)`).run()
  const { results } = await env.DB.prepare(`SELECT name FROM _norte_migrations`).all<{ name: string }>()
  const done = new Set(results.map((r) => r.name))
  for (const path of Object.keys(files).sort()) {
    const name = path.split("/").pop()!
    if (done.has(name)) continue
    const stmts = statements(files[path]).map((s) => env.DB.prepare(s))
    await env.DB.batch([...stmts, env.DB.prepare(`INSERT INTO _norte_migrations (name, at) VALUES (?, ?)`).bind(name, Date.now())])
  }
}
