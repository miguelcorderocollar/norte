import { DatabaseSync } from "node:sqlite"

/**
 * A minimal D1 stand-in over node:sqlite that counts every query (a batch of n counts as n) and every round trip
 * (`calls`: one per run/all/first, one per batch, which is what costs latency and D1 subrequests).
 */
export function fakeD1() {
  const db = new DatabaseSync(":memory:")
  const counter = { queries: 0, calls: 0 }
  const stmt = (sql: string, args: unknown[] = []) => ({
    sql,
    args,
    bind: (...a: unknown[]) => stmt(sql, a),
    run: async () => {
      counter.queries++
      counter.calls++
      return exec(sql, args)
    },
    all: async () => {
      counter.queries++
      counter.calls++
      const results = db.prepare(sql).all(...(args as never[]))
      const { changes, id } = db.prepare(`SELECT changes() AS changes, last_insert_rowid() AS id`).get() as { changes: number; id: number }
      return { results, meta: { changes, last_row_id: id } }
    },
    first: async () => {
      counter.queries++
      counter.calls++
      return db.prepare(sql).get(...(args as never[])) ?? null
    },
  })
  const exec = (sql: string, args: unknown[]) => {
    const st = db.prepare(sql)
    // Reads in a batch return their rows, like D1 (Better Auth reads its schema this way).
    if (st.columns().length) return { success: true, results: st.all(...(args as never[])), meta: { changes: 0, last_row_id: 0 } }
    const r = st.run(...(args as never[]))
    return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }
  }
  const DB = {
    prepare: (sql: string) => stmt(sql),
    exec: async (sql: string) => {
      db.exec(sql)
      return { count: 0, duration: 0 }
    },
    batch: async (stmts: ReturnType<typeof stmt>[]) => {
      counter.queries += stmts.length
      counter.calls++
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

