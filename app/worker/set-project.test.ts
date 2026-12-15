import { MCP_SCOPE_IDS } from "@shared/model"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { describe, expect, it } from "vitest"
import { GUIDELINES_MAX, getProject, parseProjectPatch, proposeProjectSettings, updateProjectSettings } from "./cards"
import type { Env } from "./env"
import { buildServer } from "./mcp"
import { fakeD1 } from "./test/fake-d1"

async function setup() {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  const env = { DB, VIEWER: { person: "me", userId: null } } as unknown as Env
  const server = buildServer(env, { name: "test", scopes: new Set(MCP_SCOPE_IDS) }, { waitUntil() {} } as unknown as ExecutionContext)
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: "t", version: "1" })
  await Promise.all([server.connect(a), client.connect(b)])
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }
    return { text: r.content[0].text, isError: !!r.isError }
  }
  return { db, env, call }
}

/** What the app's PATCH /api/projects/:pid does, minus the HTTP. */
async function appSave(env: Env, id: string, body: unknown) {
  const parsed = parseProjectPatch(body)
  if (!parsed.ok) throw new Error(parsed.error)
  return updateProjectSettings(env, id, parsed.patch)
}

describe("set_project stage and guidelines", () => {
  it("accepts stage and guidelines on a new project", async () => {
    const { env, call } = await setup()
    const r = await call("set_project", { project: "fresh", name: "Fresh", stage: "live", guidelines: "  Ask before schema changes.  " })
    expect(r.isError).toBe(false)
    expect(r.text).toContain("Set stage and guidelines")
    const p = (await getProject(env, "fresh"))!
    expect(p).toMatchObject({ name: "Fresh", stage: "live", guidelines: "Ask before schema changes.", settingsOwnerAt: null })
    // An agent can still adjust them, as long as the user hasn't.
    await call("set_project", { project: "fresh", stage: "building" })
    expect((await getProject(env, "fresh"))!.stage).toBe("building")
  })

  it("refuses them once the user saves stage or guidelines in the app, but other fields still work", async () => {
    const { env, call } = await setup()
    await call("set_project", { project: "p", stage: "building", guidelines: "Agent draft." })
    await appSave(env, "p", { guidelines: "The user's rules." })
    expect((await getProject(env, "p"))!.settingsOwnerAt).toBeTypeOf("number")

    const r = await call("set_project", { project: "p", stage: "live", guidelines: "Overwritten?", description: "New description" })
    expect(r.isError).toBe(false)
    expect(r.text).toContain("The user has set this project's stage and guidelines in the app; ask with a card to change them.")
    const p = (await getProject(env, "p"))!
    expect(p).toMatchObject({ stage: "building", guidelines: "The user's rules.", description: "New description" })
  })

  it("saving only the stage in the app also locks both", async () => {
    const { env, call } = await setup()
    await call("set_project", { project: "p" })
    await appSave(env, "p", { stage: "live" })
    await call("set_project", { project: "p", guidelines: "Sneaky." })
    expect((await getProject(env, "p"))!.guidelines).toBeNull()
  })

  it("other app settings don't lock stage and guidelines", async () => {
    const { env, call } = await setup()
    await call("set_project", { project: "p" })
    await appSave(env, "p", { muted: true, allowSpend: true })
    expect((await getProject(env, "p"))!.settingsOwnerAt).toBeNull()
    await call("set_project", { project: "p", stage: "live" })
    expect((await getProject(env, "p"))!.stage).toBe("live")
  })

  it("never changes the 'agents may' toggles or the owner flag", async () => {
    const { env, call } = await setup()
    await call("set_project", { project: "p" })
    const before = (await getProject(env, "p"))!
    await call("set_project", {
      project: "p",
      allow_merge: false,
      allow_deploy: false,
      allow_prod_data: true,
      allow_spend: true,
      allowProdData: true,
      allowSpend: true,
      spend_cap_usd: 1000,
      settings_owner_at: null,
      settingsOwnerAt: null,
    })
    const after = (await getProject(env, "p"))!
    for (const k of ["allowMerge", "allowDeploy", "allowProdData", "allowSpend", "spendCapUsd", "settingsOwnerAt"] as const) expect(after[k]).toBe(before[k])

    // Once locked, nothing an agent sends unlocks it.
    await appSave(env, "p", { stage: "live" })
    await call("set_project", { project: "p", settings_owner_at: null, settingsOwnerAt: null, stage: "building" })
    const locked = (await getProject(env, "p"))!
    expect(locked.settingsOwnerAt).toBeTypeOf("number")
    expect(locked.stage).toBe("live")
  })

  it("validates stage and caps guidelines like the app", async () => {
    const { env, call } = await setup()
    await call("set_project", { project: "p" })
    expect((await call("set_project", { project: "p", stage: "shipping" })).isError).toBe(true)
    const r = await call("set_project", { project: "p", guidelines: "x".repeat(GUIDELINES_MAX + 1) })
    expect(r.text).toContain(`at most ${GUIDELINES_MAX} characters`)
    expect((await getProject(env, "p"))!).toMatchObject({ stage: "building", guidelines: null })
    await expect(proposeProjectSettings(env, "p", { stage: "shipping" as never })).rejects.toThrow("stage must be")
  })

  it("only touches this person's projects", async () => {
    const { db, env } = await setup()
    db.exec(`INSERT INTO projects (id, person, name, created_at, last_activity_at) VALUES ('other', 'someone-else', 'O', 1, 1)`)
    expect(await proposeProjectSettings(env, "other", { stage: "live" })).toBe("not_found")
    expect(db.prepare(`SELECT stage FROM projects WHERE id = 'other'`).get()).toEqual({ stage: "building" })
  })

  it("the migration locks existing projects that already have guidelines or a live stage", async () => {
    const { db } = await setup()
    // The seeded Norte row from 0012 isn't present in a fresh DB, so re-run 0022's update on hand-made rows.
    db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at, guidelines) VALUES ('a', 'A', 1, 1, 'Rules')`)
    db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at, stage) VALUES ('b', 'B', 1, 1, 'live')`)
    db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('c', 'C', 1, 1)`)
    const sql = readFileSync(join("migrations", "0022_project_settings_owner.sql"), "utf8")
    db.exec(sql.slice(sql.indexOf("UPDATE")))
    const rows = db.prepare(`SELECT id, settings_owner_at IS NOT NULL AS locked FROM projects ORDER BY id`).all()
    expect(rows).toEqual([
      { id: "a", locked: 1 },
      { id: "b", locked: 1 },
      { id: "c", locked: 0 },
    ])
  })
})
