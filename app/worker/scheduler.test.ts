import { readdirSync, readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import type { Env } from "./env"
import { runScheduler } from "./notify"

/** A minimal D1 stand-in over node:sqlite that counts every query (a batch of n counts as n, like D1 subrequests). */
function fakeD1() {
  const db = new DatabaseSync(":memory:")
  const counter = { queries: 0 }
  const stmt = (sql: string, args: unknown[] = []) => ({
    sql,
    args,
    bind: (...a: unknown[]) => stmt(sql, a),
    run: async () => {
      counter.queries++
      return exec(sql, args)
    },
    all: async () => {
      counter.queries++
      return { results: db.prepare(sql).all(...(args as never[])) }
    },
    first: async () => {
      counter.queries++
      return db.prepare(sql).get(...(args as never[])) ?? null
    },
  })
  const exec = (sql: string, args: unknown[]) => {
    const r = db.prepare(sql).run(...(args as never[]))
    return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }
  }
  const DB = {
    prepare: (sql: string) => stmt(sql),
    batch: async (stmts: ReturnType<typeof stmt>[]) => {
      counter.queries += stmts.length
      const out = []
      db.exec("BEGIN")
      try {
        for (const s of stmts) out.push(exec(s.sql, s.args))
        db.exec("COMMIT")
      } catch (e) {
        db.exec("ROLLBACK")
        throw e
      }
      return out
    },
  }
  return { db, counter, DB: DB as unknown as D1Database }
}

describe("runScheduler", () => {
  it("handles 100 expiring cards in a bounded number of queries", async () => {
    const { db, counter, DB } = fakeD1()
    for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
    db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('p', 'P', 1, 1)`)
    const ins = db.prepare(
      `INSERT INTO cards (project_id, type, ask, why, default_action, default_at, kind, effort, status, created_at, updated_at)
       VALUES ('p', 'question', ?, 'w', 'do it', ?, 'ideas', 'tap', 'waiting', 1, 1)`,
    )
    for (let i = 0; i < 100; i++) ins.run(`expired ${i}`, 1)
    for (let i = 0; i < 100; i++) ins.run(`fresh ${i}`, Date.now() + 1e9)
    db.prepare(`INSERT INTO settings (person, data) VALUES ('me', ?)`).run(JSON.stringify({ notifyMode: "every", quietHours: null, windows: [] }))

    const env = { DB } as unknown as Env
    const res = await runScheduler(env)
    console.log("queries:", counter.queries)

    expect(res.defaulted).toBe(100)
    expect(counter.queries).toBeLessThan(20)
    expect(db.prepare(`SELECT COUNT(*) n FROM cards WHERE status='defaulted'`).get()).toEqual({ n: 100 })
    expect(db.prepare(`SELECT COUNT(*) n FROM card_events WHERE type='defaulted'`).get()).toEqual({ n: 100 })
    expect(db.prepare(`SELECT COUNT(*) n FROM cards WHERE status='waiting' AND notified_at IS NOT NULL`).get()).toEqual({ n: 100 })
    expect(db.prepare(`SELECT COUNT(*) n FROM notifications`).get()).toEqual({ n: 1 })
  })
})
