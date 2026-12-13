import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import type { Env } from "./env"
import { runScheduler } from "./notify"

import { fakeD1 } from "./test/fake-d1"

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
