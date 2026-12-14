import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { matchesAll } from "@shared/match"
import { MARK_CLOSE, MARK_OPEN } from "@shared/model"
import type { Env } from "./env"
import { search } from "./search"
import { fakeD1 } from "./test/fake-d1"

function setup() {
  const { db, DB, counter } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('a', 'Alpha', 1, 1), ('b', 'Beta', 1, 1)`)
  const card = db.prepare(
    `INSERT INTO cards (project_id, type, ask, why, default_action, default_at, kind, effort, status, created_at, updated_at)
     VALUES (?, 'question', ?, 'w', 'd', 1, 'ideas', 'tap', ?, 1, 1)`,
  )
  return { db, env: { DB, VIEWER: { person: "me", userId: null } } as unknown as Env, card, counter }
}

describe("search filters run inside the query (#39)", () => {
  it("a narrow project filter finds a hit that ranks below the top 300", async () => {
    const { env, card } = setup()
    for (let i = 0; i < 350; i++) card.run("a", "widget widget widget", "waiting")
    card.run("b", "one widget here among many other words to rank lower", "waiting")
    const all = await search(env, { q: "widget", limit: 500 })
    expect(all.cards.some((c) => c.projectId === "b")).toBe(false) // capped at 300 candidates, so unfiltered misses it
    const r = await search(env, { q: "widget", project: "b" })
    expect(r.cards.map((c) => c.projectId)).toEqual(["b"])
  })

  it("status and type filters push down too", async () => {
    const { env, card } = setup()
    for (let i = 0; i < 350; i++) card.run("a", "widget widget widget", "waiting")
    card.run("a", "a widget that was answered long ago in a long sentence", "answered")
    const r = await search(env, { q: "widget", status: ["answered"] })
    expect(r.cards.map((c) => c.status)).toEqual(["answered"])
    const t = await search(env, { q: "widget", type: ["project"] })
    expect(t.cards).toEqual([])
    const p = await search(env, { q: "alpha", type: ["project"] })
    expect(p.projects.map((x) => x.id)).toEqual(["a"])
  })

  it("filters add no queries", async () => {
    const { env, card, counter } = setup()
    card.run("a", "widget", "waiting")
    counter.queries = 0
    await search(env, { q: "widget", project: "a", status: ["waiting"], type: ["card"] })
    const filtered = counter.queries
    counter.queries = 0
    await search(env, { q: "widget" })
    expect(filtered).toBe(counter.queries)
  })
})

describe("highlight marks in user text (#39)", () => {
  it("are stripped on index, so highlighting still works", async () => {
    const { env, card, db } = setup()
    card.run("a", `gizmo ${MARK_OPEN}broken${MARK_CLOSE} title`, "waiting")
    const r = await search(env, { q: "gizmo" })
    expect(r.cards[0].title).toBe(`${MARK_OPEN}gizmo${MARK_CLOSE} broken title`)
    // Updates are stripped too.
    db.exec(`UPDATE cards SET ask = 'zebra ' || char(2) || 'x' || char(3)`)
    expect((await search(env, { q: "zebra" })).cards[0].title).toBe(`${MARK_OPEN}zebra${MARK_CLOSE} x`)
  })
})

describe("projects are indexed by id (#39)", () => {
  it("renames, deletes and new projects keep the index right", async () => {
    const { env, db } = setup()
    db.exec(`UPDATE projects SET name = 'Gamma' WHERE id = 'a'`)
    expect((await search(env, { q: "alpha" })).projects).toEqual([])
    expect((await search(env, { q: "gamma" })).projects.map((p) => p.id)).toEqual(["a"])
    db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('c', 'Delta', 1, 1)`)
    expect((await search(env, { q: "delta" })).projects.map((p) => p.id)).toEqual(["c"])
    db.exec(`DELETE FROM projects WHERE id = 'b'`)
    expect((await search(env, { q: "beta" })).projects).toEqual([])
    // Index rows for projects don't collide with cards.
    expect(db.prepare(`SELECT COUNT(*) n FROM search_index WHERE kind = 'project'`).get()).toEqual({ n: 2 })
  })
})

describe("in-page filter matches like search", () => {
  it("matches word starts, endings and accents", () => {
    expect(matchesAll("Keep the keyboard open", "keyb op")).toBe(true)
    expect(matchesAll("She is running fast", "run")).toBe(true)
    expect(matchesAll("a run", "running")).toBe(true)
    expect(matchesAll("Café notes", "cafe")).toBe(true)
    expect(matchesAll("keyboard", "board")).toBe(false)
    expect(matchesAll("keyboard", "keyboard mouse")).toBe(false)
    expect(matchesAll("anything", "  ")).toBe(true)
  })
})
