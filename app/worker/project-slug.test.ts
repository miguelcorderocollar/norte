import { MCP_SCOPE_IDS } from "@shared/model"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { describe, expect, it } from "vitest"
import { getProject, listCards, updateProjectSettings, upsertProject } from "./cards"
import type { Env } from "./env"
import { listThreads } from "./feedback"
import { buildServer } from "./mcp"
import { setIconFromApp } from "./project-icon"
import { removeAlias, renameProjectSlug, resolveProjectId } from "./project-slug"
import { search } from "./search"
import { fakeD1 } from "./test/fake-d1"
import worker from "./index"

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

/** One database, and an MCP client and env per person. */
async function setup(migrate = true) {
  const { db, DB } = fakeD1()
  // The API test lets the Worker apply them itself (it would otherwise try again on its first request).
  if (migrate) for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  const as = async (person: string) => {
    const env = { DB, VIEWER: { person, userId: null } } as unknown as Env
    const server = buildServer(env, { name: "test", scopes: new Set(MCP_SCOPE_IDS) }, { waitUntil() {} } as unknown as ExecutionContext)
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: "t", version: "1" })
    await Promise.all([server.connect(a), client.connect(b)])
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean }
      return { text: r.content[0].text, isError: !!r.isError }
    }
    return { env, call }
  }
  return { db, DB, as }
}

const ASK = { type: "question", why: "Two ways to go.", choices: ["Agent picks A", "Agent picks B"], default_action: "Agent picks A", kind: "design", effort: "tap" }

/** A project with a row in every table that points at it. */
type Setup = Awaited<ReturnType<typeof setup>>
type Person = Awaited<ReturnType<Setup["as"]>>

async function fullProject(db: Setup["db"], me: Person) {
  await me.call("set_project", { project: "dino-dash", name: "Dino Dash", description: "A runner game", stage: "live", guidelines: "Ask before changing levels." })
  const a = await me.call("ask", { project: "dino-dash", ask: "Which jump height feels right?", ...ASK })
  expect(a.text).toContain("Card #")
  await me.call("ask", { project: "dino-dash", ask: "Ship the night level this week?", ...ASK })
  await me.call("check", { project: "dino-dash", agent: "builder" }) // agent_guidelines_seen
  await setIconFromApp(me.env, "dino-dash", PNG, "image/png")
  const general = (await listThreads(me.env, { projectId: "dino-dash" })).find((t) => t.isGeneral)!
  db.exec(`INSERT INTO feedback_items (thread_id, author, body, created_at, updated_at) VALUES (${general.id}, 'me', 'Jump feels floaty', 1, 1)`)
  db.exec(`INSERT INTO project_members (project_id, person, added_by, created_at) VALUES ('dino-dash', 'friend', 'me', 1)`)
  db.exec(`INSERT INTO voice_calls (person, started_at, ended_at) VALUES ('me', 1, 2)`)
  db.exec(`INSERT INTO voice_call_actions (call_id, kind, tool, project_id, at) VALUES (1, 'answered', 'answer_card', 'dino-dash', 1)`)
}

/** Rows per table still on a project id. */
function rowsOn(db: Setup["db"], id: string) {
  const count = (sql: string) => (db.prepare(sql).get(id) as { n: number }).n
  return {
    projects: count(`SELECT COUNT(*) AS n FROM projects WHERE id = ?`),
    cards: count(`SELECT COUNT(*) AS n FROM cards WHERE project_id = ?`),
    threads: count(`SELECT COUNT(*) AS n FROM feedback_threads WHERE project_id = ?`),
    members: count(`SELECT COUNT(*) AS n FROM project_members WHERE project_id = ?`),
    icons: count(`SELECT COUNT(*) AS n FROM project_icons WHERE project_id = ?`),
    events: count(`SELECT COUNT(*) AS n FROM events WHERE project_id = ?`),
    seen: count(`SELECT COUNT(*) AS n FROM agent_guidelines_seen WHERE project_id = ?`),
    voice: count(`SELECT COUNT(*) AS n FROM voice_call_actions WHERE project_id = ?`),
    search: count(`SELECT COUNT(*) AS n FROM search_index WHERE kind = 'project' AND ref = ?`),
  }
}

describe("renaming a project's slug (#255)", () => {
  it("moves every row to the new slug and keeps the old one as an alias", async () => {
    const { db, as } = await setup()
    const me = await as("me")
    await fullProject(db, me)
    const before = rowsOn(db, "dino-dash")
    expect(Object.values(before).every((n) => n > 0)).toBe(true)
    const old = (await getProject(me.env, "dino-dash"))!

    const r = await me.call("set_project", { project: "dino-dash", new_slug: "Star Runner" })
    expect(r.isError).toBe(false)
    expect(r.text).toContain(`Renamed the slug from "dino-dash" to "star-runner"`)

    expect(Object.values(rowsOn(db, "dino-dash")).every((n) => n === 0)).toBe(true)
    expect(rowsOn(db, "star-runner")).toEqual(before)
    const p = (await getProject(me.env, "star-runner"))!
    // Every column came along, not just the ones this test knows about.
    const { id: _a, aliases: _b, iconUrl: _c, ...rest } = p
    const { id: _d, aliases: _e, iconUrl: _f, ...oldRest } = old
    expect(rest).toEqual(oldRest)
    expect(p.aliases).toEqual(["dino-dash"])
    // One General thread, and its notes with it.
    expect((await listThreads(me.env, { projectId: "star-runner" })).filter((t) => t.isGeneral)).toHaveLength(1)
    expect(db.prepare(`SELECT COUNT(*) AS n FROM feedback_items i JOIN feedback_threads t ON t.id = i.thread_id WHERE t.project_id = 'star-runner'`).get()).toEqual({ n: 1 })
    // Search finds it under the new id.
    const hits = await search(me.env, { q: "Dino", type: ["project"] })
    expect(hits.projects.map((h) => h.id)).toEqual(["star-runner"])
    // The member still sees it.
    const friend = await as("friend")
    expect((await getProject(friend.env, "star-runner"))?.role).toBe("member")
  })

  it("old slugs act on the renamed project in MCP", async () => {
    const { db, as } = await setup()
    const me = await as("me")
    await fullProject(db, me)
    await renameProjectSlug(me.env, "dino-dash", "star-runner")

    const check = await me.call("check", { project: "dino-dash", agent: "other" })
    expect(check.text).toContain(`Project "dino-dash" was renamed to "star-runner"`)
    expect(check.text).toContain("Still waiting on the user: 2 card(s)")

    const ask = await me.call("ask", { project: "dino-dash", ask: "Add a boss at the end of world two?", ...ASK })
    expect(ask.text).toContain("Card #")
    expect(ask.text).toContain(`was renamed to "star-runner"`)
    expect(db.prepare(`SELECT COUNT(*) AS n FROM projects WHERE id = 'dino-dash'`).get()).toEqual({ n: 0 })
    expect(await listCards(me.env, { projectId: "star-runner" })).toHaveLength(3)

    expect((await me.call("list_cards", { project: "dino-dash", compact: true })).text).toContain("boss")
    expect((await me.call("search", { query: "boss", project: "dino-dash" })).text).toContain("boss")
    expect((await me.call("feedback_threads", { project: "dino-dash" })).text).toContain("[star-runner]")
    const set = await me.call("set_project", { project: "dino-dash", description: "Endless runner" })
    expect(set.text).toContain("Project star-runner")
    expect((await getProject(me.env, "star-runner"))!.description).toBe("Endless runner")
    expect((await me.call("projects", {})).text).toContain("old slugs, still working: dino-dash")
    expect(await resolveProjectId(me.env, "Dino Dash")).toBe("star-runner")
  })

  it("old slugs act on the renamed project in the API", async () => {
    const { db, DB, as } = await setup(false)
    const env = { DB, VIEWER: { person: "me", userId: null }, DEV_MODE: "true", BETTER_AUTH_SECRET: `slug-${"x".repeat(32)}`, ALLOWED_GITHUB: "someone", EMAIL_FROM: "x <x@example.com>" } as unknown as Env
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
    const call = async (method: string, path: string, body?: unknown) => {
      const res = await worker.fetch(new Request(`http://localhost:5173${path}`, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx)
      return { status: res.status, json: (await res.json()) as Record<string, unknown> & { error?: string } }
    }
    expect((await call("GET", "/api/projects")).status).toBe(200) // applies the migrations
    const me = await as("me")
    await fullProject(db, me)
    const renamed = await call("POST", "/api/projects/dino-dash/slug", { slug: "star-runner" })
    expect(renamed.status).toBe(200)
    expect(renamed.json).toMatchObject({ id: "star-runner", aliases: ["dino-dash"] })

    // The app redirects /projects/dino-dash to the id this returns.
    expect((await call("GET", "/api/projects/dino-dash")).json.id).toBe("star-runner")
    expect(((await call("GET", "/api/cards?project=dino-dash")).json as unknown as unknown[]).length).toBe(2)
    expect(((await call("GET", "/api/feedback?project=dino-dash")).json as unknown as unknown[]).length).toBe(1)
    expect((await call("PATCH", "/api/projects/dino-dash", { muted: true })).json).toMatchObject({ id: "star-runner", muted: true })
    expect((await call("GET", "/api/projects/dino-dash/members")).status).toBe(200)

    // Removing the alias frees it.
    const removed = await call("DELETE", "/api/projects/star-runner/aliases/dino-dash")
    expect(removed.json).toMatchObject({ id: "star-runner", aliases: [] })
    expect((await call("GET", "/api/projects/dino-dash")).status).toBe(404)
  })

  it("refuses a slug that is taken by a project or an alias, with a clear message", async () => {
    const { as } = await setup()
    const me = await as("me")
    await upsertProject(me.env, { project: "dino-dash" })
    await upsertProject(me.env, { project: "moon-base" })
    await upsertProject(me.env, { project: "tide-pool" })
    await renameProjectSlug(me.env, "tide-pool", "reef")

    const taken = await me.call("set_project", { project: "dino-dash", new_slug: "moon-base" })
    expect(taken.isError).toBe(true)
    expect(taken.text).toContain(`The slug "moon-base" is taken by another project`)
    expect(await renameProjectSlug(me.env, "dino-dash", "tide-pool")).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("old slug of another project") })
    expect(await renameProjectSlug(me.env, "dino-dash", "!!!")).toMatchObject({ ok: false, status: 400 })
    expect((await getProject(me.env, "dino-dash"))!.id).toBe("dino-dash")

    // Renaming a project that doesn't exist creates nothing.
    const none = await me.call("set_project", { project: "ghost", new_slug: "spirit" })
    expect(none.isError).toBe(true)
    expect(await getProject(me.env, "ghost")).toBeNull()
    expect(await getProject(me.env, "spirit")).toBeNull()
  })

  it("taking back the project's own old slug swaps them", async () => {
    const { db, as } = await setup()
    const me = await as("me")
    await upsertProject(me.env, { project: "dino-dash" })
    await renameProjectSlug(me.env, "dino-dash", "star-runner")
    expect(await renameProjectSlug(me.env, "star-runner", "dino-dash")).toEqual({ ok: true, id: "dino-dash", from: "star-runner" })
    expect((await getProject(me.env, "dino-dash"))!.aliases).toEqual(["star-runner"])
    expect(db.prepare(`SELECT COUNT(*) AS n FROM project_aliases`).get()).toEqual({ n: 1 })
    // A second rename keeps every old slug on the project.
    await renameProjectSlug(me.env, "dino-dash", "comet")
    expect((await getProject(me.env, "comet"))!.aliases.sort()).toEqual(["dino-dash", "star-runner"])
    expect(await resolveProjectId(me.env, "star-runner")).toBe("comet")
  })

  it("a new project can't take a live alias; removing the alias frees it", async () => {
    const { as } = await setup()
    const me = await as("me")
    const stranger = await as("stranger")
    await upsertProject(me.env, { project: "dino-dash" })
    await renameProjectSlug(me.env, "dino-dash", "star-runner")

    const r = await stranger.call("ask", { project: "dino-dash", ask: "Can I use this name?", ...ASK })
    expect(r.isError).toBe(true)
    expect(r.text).toContain(`The project id "dino-dash" belongs to someone else`)
    expect(await getProject(stranger.env, "dino-dash")).toBeNull()

    expect(await removeAlias(stranger.env, "star-runner", "dino-dash")).toMatchObject({ ok: false, status: 404 })
    expect(await removeAlias(me.env, "star-runner", "dino-dash")).toEqual({ ok: true })
    const again = await stranger.call("ask", { project: "dino-dash", ask: "Can I use this name now?", ...ASK })
    expect(again.text).toContain("Card #")
    expect((await getProject(stranger.env, "dino-dash"))!.role).toBe("owner")
    expect((await getProject(me.env, "star-runner"))!.aliases).toEqual([])
  })

  it("only the owner renames or removes an old slug", async () => {
    const { db, as } = await setup()
    const me = await as("me")
    await upsertProject(me.env, { project: "dino-dash" })
    db.exec(`INSERT INTO project_members (project_id, person, added_by, created_at) VALUES ('dino-dash', 'friend', 'me', 1)`)
    const friend = await as("friend")
    const stranger = await as("stranger")

    const r = await friend.call("set_project", { project: "dino-dash", new_slug: "star-runner" })
    expect(r.isError).toBe(true)
    expect(r.text).toContain("Only the project's owner can change its slug.")
    expect(await renameProjectSlug(stranger.env, "dino-dash", "star-runner")).toMatchObject({ ok: false, status: 404 })
    expect(await getProject(me.env, "dino-dash")).not.toBeNull()

    await renameProjectSlug(me.env, "dino-dash", "star-runner")
    expect(await removeAlias(friend.env, "star-runner", "dino-dash")).toMatchObject({ ok: false, status: 403 })
    expect((await getProject(me.env, "star-runner"))!.aliases).toEqual(["dino-dash"])
    // Settings saved through the old slug still land on the project.
    await updateProjectSettings(me.env, "dino-dash", { name: "Star Runner" })
    expect((await getProject(me.env, "star-runner"))!.name).toBe("Star Runner")
  })
})
