import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { describe, expect, it } from "vitest"
import { MARK_CLOSE, MARK_OPEN } from "@shared/model"
import { normalizeSourceUrl } from "@shared/source"
import type { Env } from "./env"
import { createThread, deleteItem, getThread } from "./feedback"
import { buildServer } from "./mcp"
import { addQuickItem, routeQuickItem } from "./routing"
import { search } from "./search"
import { fakeD1 } from "./test/fake-d1"

// Notes across threads, more search filters, and shared-link lookup through MCP (#157).

function setup() {
  const { db, DB, counter } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('a', 'Alpha', 1, 1), ('b', 'Beta', 1, 1)`)
  const env = { DB, VIEWER: { person: "me", userId: null } } as unknown as Env
  const note = (threadId: number, body: string, o: { tag?: string; status?: string; at?: number; url?: string; title?: string } = {}) => {
    const r = db
      .prepare(
        `INSERT INTO feedback_items (thread_id, author, body, title, status, tag, source_url, source_title, created_at, updated_at) VALUES (?, 'me', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(threadId, body, body.split(" ").slice(0, 3).join(" "), o.status ?? "new", o.tag ?? null, o.url ?? null, o.title ?? null, o.at ?? 1000, o.at ?? 1000)
    return Number(r.lastInsertRowid)
  }
  const card = (project: string, ask: string, o: { priority?: string; kind?: string; at?: number } = {}) =>
    db
      .prepare(
        `INSERT INTO cards (project_id, type, ask, why, default_action, default_at, kind, effort, priority, status, created_at, updated_at) VALUES (?, 'question', ?, 'w', 'd', 1, ?, 'tap', ?, 'waiting', ?, ?)`,
      )
      .run(project, ask, o.kind ?? "ideas", o.priority ?? "normal", o.at ?? 1000, o.at ?? 1000)
  return { db, env, counter, note, card }
}

async function threads(env: Env) {
  const a = (await createThread(env, { title: "Alpha notes", project: "a" })).thread.id
  const b = (await createThread(env, { title: "Beta notes", project: "b" })).thread.id
  return { a, b }
}

type Res = { isError?: boolean; content: { text: string }[] }
const text = (r: unknown) => (r as Res).content.map((c) => c.text).join("\n")
async function connect(env: Env, scopes: string[]) {
  const server = buildServer(env, { name: "app", scopes: new Set(scopes) }, { waitUntil() {} } as unknown as ExecutionContext)
  const [x, y] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: "t", version: "1" })
  await Promise.all([server.connect(x), client.connect(y)])
  return client
}

describe("notes across threads (#157)", () => {
  it("lists notes of every thread by status and tag, with no words", async () => {
    const { env, note } = setup()
    const { a, b } = await threads(env)
    note(a, "Login crashes on submit", { tag: "bug", status: "new", at: 3000 })
    note(b, "Export fails silently", { tag: "bug", status: "seen", at: 2000 })
    note(b, "Export is slow", { tag: "bug", status: "addressed", at: 4000 })
    note(a, "Dark mode idea", { tag: "idea", status: "new", at: 5000 })
    const open = await search(env, { q: "", tag: "bug", status: ["new", "seen", "in_progress"] })
    // Newest first, across both threads and projects. Addressed and other tags stay out.
    expect(open.feedback.map((h) => [h.projectId, h.tag, h.status])).toEqual([
      ["a", "bug", "new"],
      ["b", "bug", "seen"],
    ])
    expect(open.feedback[0].snippet).toContain("Login crashes on submit")
    const inB = await search(env, { q: "", tag: "bug", project: "b" })
    expect(inB.feedback).toHaveLength(2)
    // Threads and comments aren't listed, only notes; and nothing without a filter.
    expect(open.projects).toEqual([])
    expect((await search(env, { q: "" })).feedback).toEqual([])
  })

  it("skips deleted notes and other people's notes", async () => {
    const { env, db, note } = setup()
    const { a } = await threads(env)
    const gone = note(a, "Deleted bug", { tag: "bug" })
    note(a, "Kept bug", { tag: "bug" })
    await deleteItem(env, gone)
    // Their own project, not shared: its notes aren't this person's to see (#88).
    db.exec(`INSERT INTO projects (id, person, name, created_at, last_activity_at) VALUES ('theirs', 'someone-else', 'Theirs', 1, 1)`)
    db.exec(`INSERT INTO feedback_threads (person, project_id, title, created_at, updated_at) VALUES ('someone-else', 'theirs', 'Theirs', 1, 1)`)
    const other = Number((db.prepare(`SELECT max(id) AS id FROM feedback_threads`).get() as { id: number }).id)
    note(other, "Someone else's bug", { tag: "bug" })
    expect((await search(env, { q: "", tag: "bug" })).feedback.map((h) => h.snippet)).toEqual([expect.stringContaining("Kept bug")])
    expect((await search(env, { q: "bug", tag: "bug" })).feedback.map((h) => h.snippet.split(MARK_OPEN).join("").split(MARK_CLOSE).join(""))).toEqual([expect.stringContaining("Kept bug")])
  })

  it("is one query, like any search", async () => {
    const { env, counter, note } = setup()
    const { a } = await threads(env)
    note(a, "A bug", { tag: "bug" })
    counter.queries = 0
    const hits = await search(env, { q: "", tag: "bug", status: ["new"], project: "a" })
    expect(hits.feedback).toHaveLength(1)
    // The list, then the lookup of what each hit points at (one query per kind).
    expect(counter.queries).toBeLessThanOrEqual(1 + 5)
    counter.queries = 0
    await search(env, { q: "bug", tag: "bug" })
    expect(counter.queries).toBeLessThanOrEqual(1 + 5)
  })

  it("through MCP: `search` without a query, and the feedback scope", async () => {
    const { env, note } = setup()
    const { a } = await threads(env)
    note(a, "Login crashes on submit", { tag: "bug" })
    const full = await connect(env, ["read", "feedback"])
    const r = text(await full.callTool({ name: "search", arguments: { tag: "bug", project: "a" } }))
    expect(r).toContain("[bug]")
    expect(r).toContain("Login crashes on submit")
    // Without the feedback scope there are no notes to list, and the tool says nothing about them.
    const readOnly = await connect(env, ["read"])
    expect(text(await readOnly.callTool({ name: "search", arguments: { tag: "bug" } }))).not.toContain("Login crashes")
    // Nothing to go on.
    expect(text(await full.callTool({ name: "search", arguments: {} }))).toContain("Give words to find, or a filter")
  })
})

describe("more search filters (#157)", () => {
  it("tag, priority, kind and dates narrow a words search", async () => {
    const { env, note, card } = setup()
    const { a } = await threads(env)
    note(a, "widget is broken", { tag: "bug", at: 1_000 })
    note(a, "widget could be nicer", { tag: "idea", at: 2_000 })
    card("a", "widget direction", { priority: "high", kind: "direction", at: 3_000 })
    card("a", "widget review", { priority: "low", kind: "review", at: 4_000 })
    expect((await search(env, { q: "widget", tag: "bug" })).feedback).toHaveLength(1)
    expect((await search(env, { q: "widget", tag: "bug" })).cards).toHaveLength(0) // a tag is a note thing
    expect((await search(env, { q: "widget", priority: "high" })).cards.map((c) => c.id)).toHaveLength(1)
    expect((await search(env, { q: "widget", priority: "high" })).feedback).toHaveLength(0)
    expect((await search(env, { q: "widget", cardKind: "review" })).cards).toHaveLength(1)
    // Created at or after `after`, before `before`.
    const mid = await search(env, { q: "widget", after: 2_000, before: 4_000 })
    expect([mid.feedback.length, mid.cards.length]).toEqual([1, 1])
    // The same filters list without words, cards and notes together, newest first.
    const list = await search(env, { q: "", after: 1_500 })
    expect(list.cards.map((c) => c.title)).toEqual(["widget review", "widget direction"])
    expect(list.feedback).toHaveLength(1)
  })

  it("through MCP: bad dates are said so, a bad kind is refused by the schema", async () => {
    const { env, card } = setup()
    card("a", "widget direction", { priority: "high", kind: "direction", at: Date.parse("2026-12-05") })
    const c = await connect(env, ["read", "feedback"])
    expect(text(await c.callTool({ name: "search", arguments: { query: "widget", after: "nope" } }))).toContain("Couldn't read the date")
    expect(text(await c.callTool({ name: "search", arguments: { query: "widget", priority: "high", after: "2026-12-01", before: "2026-12-10" } }))).toContain("**widget** direction")
    expect(text(await c.callTool({ name: "search", arguments: { query: "widget", before: "2026-12-01" } }))).toContain("Nothing found")
    expect((await c.callTool({ name: "search", arguments: { query: "widget", kind: "bogus" } }).catch((e: Error) => ({ isError: true, content: [{ text: e.message }] }))) as Res).toHaveProperty("isError", true)
  })
})

describe("shared links (#157)", () => {
  it("normalizes a link to one form", () => {
    expect(normalizeSourceUrl("https://Example.com/a/?utm_source=x&id=2#top")).toBe("https://example.com/a?id=2")
    expect(normalizeSourceUrl("https://example.com/")).toBe("https://example.com")
    expect(normalizeSourceUrl("javascript:alert(1)")).toBeNull()
    expect(normalizeSourceUrl("not a link")).toBeNull()
  })

  // A quick note is listed once routing is done (#164). No model here, so it stays in the Inbox.
  const noModel = (async () => new Response("", { status: 500 })) as typeof fetch
  const routed = async (env: Env, ...ids: number[]) => {
    for (const id of ids) await routeQuickItem(env, id, noModel)
  }

  it("a shared note keeps its URL and title as fields, and the text as sent", async () => {
    const { env } = setup()
    const body = "Great read\nhttps://example.com/post?utm_source=share"
    const { itemId, threadId } = await addQuickItem(env, body, "c1", { url: "https://example.com/post?utm_source=share#x", title: " A post " })
    await routed(env, itemId)
    const item = (await getThread(env, threadId))!.items.find((i) => i.id === itemId)!
    expect(item.body).toBe(body)
    expect([item.sourceUrl, item.sourceTitle]).toEqual(["https://example.com/post", "A post"])
    // A plain note has no source, and junk isn't kept.
    const plain = await addQuickItem(env, "no link", "c2", { url: "ftp://x", title: 5 })
    await routed(env, plain.itemId)
    expect((await getThread(env, plain.threadId))!.items.find((i) => i.id === plain.itemId)).toMatchObject({ sourceUrl: null, sourceTitle: null })
  })

  it("`search url=` finds it in any form of the link; `feedback_read` shows it", async () => {
    const { env } = setup()
    const { itemId, threadId } = await addQuickItem(env, "Great read https://example.com/post", "c1", { url: "https://example.com/post", title: "A post" })
    await routed(env, itemId)
    await addQuickItem(env, "Other page", "c2", { url: "https://example.com/other", title: "Other" })
    const hits = await search(env, { q: "", url: "https://EXAMPLE.com/post/?utm_campaign=z#frag" })
    expect(hits.feedback.map((h) => [h.id, h.sourceUrl, h.sourceTitle])).toEqual([[itemId, "https://example.com/post", "A post"]])
    expect((await search(env, { q: "great", url: "https://example.com/other" })).feedback).toEqual([])
    expect((await search(env, { q: "", url: "not a url" })).feedback).toEqual([])

    const c = await connect(env, ["read", "feedback"])
    const found = text(await c.callTool({ name: "search", arguments: { url: "https://example.com/post" } }))
    expect(found).toContain(`item #${itemId}`)
    expect(found).toContain("<https://example.com/post>")
    expect(text(await c.callTool({ name: "feedback_read", arguments: { thread_id: threadId, mark_seen: false } }))).toContain("shared from: A post <https://example.com/post>")
    // No scope, no notes.
    const readOnly = await connect(env, ["read"])
    expect(text(await readOnly.callTool({ name: "search", arguments: { url: "https://example.com/post" } }))).not.toContain("item #")
  })
})
