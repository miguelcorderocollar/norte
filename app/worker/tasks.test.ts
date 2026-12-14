import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import type { Env } from "./env"
import { homeSummary, listCards, listProjects } from "./cards"
import { notifyOnAsk, runScheduler, taskLine } from "./notify"
import { fakeD1 } from "./test/fake-d1"

function setup() {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('p', 'P', 1, 1)`)
  const ins = db.prepare(
    `INSERT INTO cards (project_id, type, ask, why, default_action, default_at, kind, effort, status, deferred_until, created_at, updated_at)
     VALUES ('p', ?, ?, 'w', 'do it', ?, 'ideas', 'tap', 'waiting', ?, 1, 1)`,
  )
  const later = Date.now() + 1e9
  ins.run("question", "decide", later, null)
  ins.run("task", "do a", later, null)
  ins.run("task", "do b", later, null)
  ins.run("task", "do c (snoozed)", later, later)
  return { db, env: { DB, VIEWER: { person: "me", userId: null } } as unknown as Env }
}

describe("tasks apart from decisions", () => {
  it("home counts decisions in waiting and tasks on their own", async () => {
    const { env } = setup()
    const h = await homeSummary(env)
    expect(h.waiting).toBe(1)
    expect(h.tasks).toBe(2)
    expect(h.projects[0].waiting).toBe(1)
    expect(h.kinds).toEqual([{ kind: "ideas", waiting: 1 }])
  })

  it("a project counts its tasks and its open notes", async () => {
    const { db, env } = setup()
    db.exec(`INSERT INTO feedback_threads (id, project_id, title, created_at, updated_at) VALUES (1, 'p', 'T', 1, 1)`)
    const note = db.prepare(`INSERT INTO feedback_items (thread_id, author, body, status, deleted_at, created_at, updated_at) VALUES (1, 'me', 'n', ?, ?, 1, 1)`)
    note.run("new", null)
    note.run("in_progress", null)
    note.run("addressed", null)
    note.run("new", 5)
    const [p] = await listProjects(env)
    expect({ waiting: p.waiting, tasks: p.tasks, openNotes: p.openNotes }).toEqual({ waiting: 4, tasks: 3, openNotes: 2 })
  })

  it("lists filter by type", async () => {
    const { env } = setup()
    expect((await listCards(env, { status: ["waiting"], excludeType: ["task"] })).map((c) => c.ask)).toEqual(["decide"])
    expect(await listCards(env, { status: ["waiting"], type: ["task"], includeDeferred: true })).toHaveLength(3)
  })

  it("the digest says it in one line", () => {
    expect(taskLine(0)).toBe("")
    expect(taskLine(1)).toBe("1 task for you.")
    expect(taskLine(3)).toBe("3 tasks for you.")
  })

  it("a blocking task counts as blocking and opens in Tasks", async () => {
    const { db, env } = setup()
    db.exec(`UPDATE cards SET blocking = 1 WHERE ask = 'do a'`)
    const h = await homeSummary(env)
    expect(h.blocking).toBe(1)
    expect(h.blockingTasks).toBe(1)
  })

  it("a blocking task interrupts; a plain one stays quiet", async () => {
    const { db, env } = setup()
    db.prepare(`INSERT INTO settings (person, data) VALUES ('me', ?)`).run(JSON.stringify({ interruptBlocking: true, quietHours: null, windows: [] }))
    const card = (blocking: boolean) => ({ id: 1, type: "task", blocking, projectId: "p", projectName: "P", ask: "x" }) as never
    await notifyOnAsk(env, card(false), true)
    expect(db.prepare(`SELECT COUNT(*) n FROM notifications`).get()).toEqual({ n: 0 })
    await notifyOnAsk(env, card(true), true)
    expect(db.prepare(`SELECT COUNT(*) n FROM notifications WHERE kind = 'interrupt'`).get()).toEqual({ n: 1 })
  })

  it("a lone task still gets one push, once", async () => {
    const { db, env } = setup()
    db.exec(`DELETE FROM cards WHERE type != 'task'`)
    db.prepare(`INSERT INTO settings (person, data) VALUES ('me', ?)`).run(JSON.stringify({ notifyMode: "hourly", quietHours: null, windows: [] }))
    const first = await runScheduler(env, Date.now())
    expect(first.sent).toBeTruthy()
    const row = db.prepare(`SELECT body FROM notifications WHERE kind = 'digest'`).get() as { body: string }
    expect(row.body).toBe("2 tasks for you.") // the snoozed one is left out
    expect(db.prepare(`SELECT COUNT(*) n FROM cards WHERE notified_at IS NOT NULL`).get()).toEqual({ n: 2 })
    // Next hour: nothing new, so nothing sent.
    expect((await runScheduler(env, Date.now() + 3_600_000)).sent).toBeNull()
  })
})
