import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import type { Env } from "./env"
import { homeSummary, listCards } from "./cards"
import { taskLine } from "./notify"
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
  return { db, env: { DB } as unknown as Env }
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
})
