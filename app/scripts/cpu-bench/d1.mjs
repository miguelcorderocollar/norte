// A D1 stand-in over node:sqlite for the CPU bench. It times every query so the bench can subtract it:
// in production D1 runs elsewhere and its time is I/O, not Worker CPU.
import { DatabaseSync } from "node:sqlite"

export function timedD1(path) {
  const db = new DatabaseSync(path)
  const clock = { ms: 0, queries: 0 }
  const timed = (fn) => {
    const t = performance.now()
    try {
      return fn()
    } finally {
      clock.ms += performance.now() - t
      clock.queries++
    }
  }
  const meta = () => {
    const { changes, id } = db.prepare(`SELECT changes() AS changes, last_insert_rowid() AS id`).get()
    return { changes: Number(changes), last_row_id: Number(id), duration: 0 }
  }
  const exec = (sql, args) => {
    const st = db.prepare(sql)
    if (st.columns().length) return { success: true, results: st.all(...args), meta: meta() }
    st.run(...args)
    return { success: true, results: [], meta: meta() }
  }
  const stmt = (sql, args = []) => ({
    sql,
    args,
    bind: (...a) => stmt(sql, a),
    run: async () => timed(() => exec(sql, args)),
    all: async () => timed(() => exec(sql, args)),
    first: async (col) =>
      timed(() => {
        const row = db.prepare(sql).get(...args) ?? null
        return col && row ? row[col] : row
      }),
    raw: async () =>
      timed(() => {
        const st = db.prepare(sql)
        st.setReturnArrays?.(true)
        return st.all(...args)
      }),
  })
  const DB = {
    prepare: (sql) => stmt(sql),
    exec: async (sql) => timed(() => (db.exec(sql), { count: 0, duration: 0 })),
    batch: async (stmts) =>
      timed(() => {
        db.exec("BEGIN")
        try {
          const out = stmts.map((s) => exec(s.sql, s.args))
          db.exec("COMMIT")
          return out
        } catch (e) {
          db.exec("ROLLBACK")
          throw e
        }
      }),
  }
  return { DB, clock, db }
}
