import { DatabaseSync } from "node:sqlite"

/** A minimal D1 stand-in over node:sqlite that counts every query (a batch of n counts as n, like D1 subrequests). */
export function fakeD1() {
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

