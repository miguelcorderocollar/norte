import { describe, expect, it, vi } from "vitest"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"

/** A fresh copy of the module: a new isolate, with no "already migrated" flag. */
const fresh = async () => {
  vi.resetModules()
  return (await import("./migrate")).ensureMigrated
}

describe("ensureMigrated (#83)", () => {
  it("migrates a new database, then a new isolate checks it with one query", async () => {
    const { db, DB, counter } = fakeD1()
    const env = { DB, VIEWER: { person: "me", userId: null } } as unknown as Env
    await (await fresh())(env)
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map((r) => (r as { name: string }).name)
    expect(tables).toEqual(expect.arrayContaining(["_norte_migrations", "cards", "projects", "session"]))
    const applied = (db.prepare(`SELECT COUNT(*) AS n FROM _norte_migrations`).get() as { n: number }).n
    expect(applied).toBeGreaterThan(10)

    const before = counter.queries
    await (await fresh())(env)
    expect(counter.queries - before).toBe(1)
    expect((db.prepare(`SELECT COUNT(*) AS n FROM _norte_migrations`).get() as { n: number }).n).toBe(applied)
  })
})
