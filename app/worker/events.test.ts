import { MCP_SCOPE_IDS, type ChangesPage } from "@shared/model"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { describe, expect, it, vi } from "vitest"
import {
  ackCard,
  ackCards,
  addCardLink,
  addContext,
  addMyNote,
  answerCard,
  askCard,
  checkForAgent,
  declineCard,
  deferCard,
  expireDefaults,
  removeMyNote,
  requestMoreInfo,
  setPriority,
  undoAnswer,
  updateCardByAgent,
  withdrawCard,
  type AskInput,
} from "./cards"
import type { Env } from "./env"
import { EVENTS_KEEP_MS } from "./events"
import {
  addComment,
  addItem,
  addItemLink,
  createThread,
  deleteItem,
  editItem,
  markSeenByAgent,
  markSeenByMe,
  restoreItem,
  setItemStatus,
  setItemStatuses,
  setItemTag,
  setItemTitle,
  updateThread,
} from "./feedback"
import worker from "./index"
import { buildServer } from "./mcp"
import { addRelation } from "./relations"
import { addQuickItem, moveItem, routeQuickItem } from "./routing"
import { autoTagItem } from "./tags"
import { fakeD1 } from "./test/fake-d1"
import { autoTitleItem, autoTitleThread } from "./titles"

type Db = ReturnType<typeof fakeD1>["db"]

/** Apply the migrations and record them, so the Worker's own migrate step sees nothing to do in any test order. */
function migrate(db: Db) {
  db.exec(`CREATE TABLE IF NOT EXISTS _norte_migrations (name TEXT PRIMARY KEY, at INTEGER NOT NULL)`)
  for (const f of readdirSync("migrations").sort()) {
    db.exec(readFileSync(join("migrations", f), "utf8"))
    db.prepare(`INSERT INTO _norte_migrations (name, at) VALUES (?, 1)`).run(f)
  }
}

function setup() {
  const { db, DB, counter } = fakeD1()
  migrate(db)
  db.exec(`INSERT INTO projects (id, person, name, created_at, last_activity_at) VALUES ('p', 'me', 'P', 1, 1), ('q', 'me', 'Q', 1, 1)`)
  const env = { DB, VIEWER: { person: "me", userId: null }, OPENROUTER_API_KEY: "k" } as unknown as Env
  return { db, env, counter }
}

const card = (db: Db, id: number, project = "p", status = "waiting", defaultAt = Date.now() + 1e9) =>
  db
    .prepare(
      `INSERT INTO cards (id, person, project_id, type, ask, why, default_action, default_at, kind, effort, status, created_at, updated_at)
       VALUES (?, 'me', ?, 'question', ?, 'w', 'd', ?, 'ideas', 'tap', ?, 1, 1)`,
    )
    .run(id, project, `Card ${id}?`, defaultAt, status)

const events = (db: Db) => db.prepare(`SELECT id, person, project_id, kind, subject_id, actor FROM events ORDER BY id`).all() as Record<string, unknown>[]

/** Runs `fn` and returns the events it wrote. */
async function written(db: Db, fn: () => Promise<unknown>) {
  const before = (db.prepare(`SELECT COALESCE(MAX(id), 0) AS id FROM events`).get() as { id: number }).id
  await fn()
  return db.prepare(`SELECT project_id, kind, subject_id, actor FROM events WHERE id > ? ORDER BY id`).all(before) as Record<string, unknown>[]
}

const one = (kind: string, subject: number, actor: string, project: string | null = "p") => [{ kind, subject_id: subject, actor, project_id: project }]

const ASK: AskInput = { project: "p", type: "question", ask: "Use Postgres for the store?", why: "w", defaultAction: "d", kind: "architecture", effort: "tap" }

const reply = (content: string) => vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }))) as unknown as typeof fetch
const offline = vi.fn(async () => {
  throw new Error("offline")
}) as unknown as typeof fetch
const jev = (choice: string) =>
  vi.fn(async () => new Response(JSON.stringify({ answers: { tag: { type: "choice", choice, probabilities: { [choice]: 0.95, ui: 0.05 }, confidence: 0.95 } } }))) as unknown as typeof fetch

describe("every card mutation writes exactly one event", () => {
  it("asking: created, then merged for a near-duplicate", async () => {
    const { db, env } = setup()
    let id = 0
    expect(await written(db, async () => (id = ((await askCard(env, ASK)) as { card: { id: number } }).card.id))).toEqual(one("card.created", id, "agent"))
    expect(db.prepare(`SELECT type FROM card_events WHERE card_id = ?`).all(id)).toEqual([{ type: "asked" }])
    expect(await written(db, () => askCard(env, { ...ASK, ask: "Use Postgres for the store, really?", blocking: true, priority: "high" }))).toEqual(one("card.merged", id, "agent"))
  })

  it("a relation made with the ask is its own event", async () => {
    const { db, env } = setup()
    card(db, 1)
    const ev = await written(db, () => askCard(env, { ...ASK, follows: 1 }))
    expect(ev.map((e) => e.kind)).toEqual(["card.created", "card.linked"])
  })

  it("the app's card actions", async () => {
    const { db, env } = setup()
    card(db, 1)
    expect(await written(db, () => setPriority(env, 1, "high"))).toEqual(one("card.priority", 1, "me"))
    expect(await written(db, () => deferCard(env, 1, Date.now() + 1e6))).toEqual(one("card.deferred", 1, "me"))
    expect(await written(db, () => deferCard(env, 1, null))).toEqual(one("card.undeferred", 1, "me"))
    let note = 0
    expect(await written(db, async () => (note = (await addMyNote(env, 1, "hm"))!.eventId))).toEqual(one("card.note", 1, "me"))
    expect(db.prepare(`SELECT type, body FROM card_events WHERE id = ?`).get(note)).toEqual({ type: "note", body: "hm" })
    expect(await written(db, () => removeMyNote(env, 1, note))).toEqual(one("card.note_removed", 1, "me"))
    expect(await written(db, () => requestMoreInfo(env, 1, "Why?"))).toEqual(one("card.needs_info", 1, "me"))
    expect(await written(db, () => answerCard(env, 1, { choice: "Yes", via: "tap" }))).toEqual(one("card.answered", 1, "me"))
    expect(await written(db, () => undoAnswer(env, 1))).toEqual(one("card.undone", 1, "me"))
    expect(await written(db, () => declineCard(env, 1, "no"))).toEqual(one("card.declined", 1, "me"))
  })

  it("the agent's card actions", async () => {
    const { db, env } = setup()
    card(db, 1)
    card(db, 2)
    card(db, 3)
    expect(await written(db, () => updateCardByAgent(env, 1, { ask: "New ask?", note: "n" }, "a"))).toEqual(one("card.updated", 1, "agent"))
    expect(await written(db, () => addCardLink(env, 1, { provider: "url", kind: "other", url: "https://example.com/x" }, "a"))).toEqual(one("card.linked", 1, "agent"))
    expect(await written(db, () => addRelation(env, { type: "card", id: 1 }, { type: "card", id: 2 }, "related", { by: "a" }))).toEqual(one("card.linked", 1, "agent"))
    await requestMoreInfo(env, 1, "Why?")
    expect(await written(db, () => addContext(env, 1, { answer: "Because" }, "a"))).toEqual(one("card.context_added", 1, "agent"))
    expect(await written(db, () => withdrawCard(env, 3, "not needed", "a"))).toEqual(one("card.withdrawn", 3, "agent"))
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    await answerCard(env, 2, { choice: "No", via: "tap" })
    expect(await written(db, () => checkForAgent(env, "p", "a"))).toEqual([...one("card.delivered", 1, "agent"), ...one("card.delivered", 2, "agent")])
    expect(await written(db, () => ackCard(env, 1, "done", "a"))).toEqual(one("card.picked_up", 1, "agent"))
    expect(await written(db, () => ackCards(env, [{ id: 2, note: "done" }], "a"))).toEqual(one("card.picked_up", 2, "agent"))
  })

  it("the scheduler's defaults: one event per card that defaults", async () => {
    const { db, env } = setup()
    db.exec(`UPDATE projects SET defaults_on_at = 1`)
    card(db, 1, "p", "waiting", 5)
    card(db, 2, "q", "waiting", 5)
    card(db, 3)
    expect(await written(db, () => expireDefaults(env))).toEqual([...one("card.defaulted", 1, "norte"), ...one("card.defaulted", 2, "norte", "q")])
  })

  it("a change that doesn't apply writes no event", async () => {
    const { db, env } = setup()
    card(db, 1)
    card(db, 2)
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    expect(await written(db, () => withdrawCard(env, 1, "too late", "a"))).toEqual([])
    await checkForAgent(env, "p", "a") // delivered: the answer can't be taken back now
    expect(await written(db, () => undoAnswer(env, 1))).toEqual([])
    expect(await written(db, () => removeMyNote(env, 1, 99999))).toEqual([])
    await addRelation(env, { type: "card", id: 2 }, { type: "card", id: 1 }, "follows")
    expect(await written(db, () => addRelation(env, { type: "card", id: 2 }, { type: "card", id: 1 }, "follows", { by: "a" }))).toEqual([])
    // A rejected answer touches nothing, including the event log.
    expect(db.prepare(`SELECT COUNT(*) n FROM card_events WHERE type = 'undone'`).get()).toEqual({ n: 0 })
  })
})

describe("every note mutation writes exactly one event", () => {
  it("The user's note actions", async () => {
    const { db, env } = setup()
    let thread = 0
    expect(await written(db, async () => (thread = (await createThread(env, { title: "T", project: "p" })).thread.id))).toEqual(one("thread.created", thread, "me"))
    expect(await written(db, () => updateThread(env, thread, { title: "T2" }))).toEqual(one("thread.updated", thread, "me"))
    let n = 0
    expect(await written(db, async () => (n = await addItem(env, thread, "Login is slow", "me")))).toEqual(one("note.added", n, "me"))
    expect(await written(db, () => editItem(env, n, "Login is very slow"))).toEqual(one("note.edited", n, "me"))
    expect(await written(db, () => setItemTitle(env, n, "Slow login"))).toEqual(one("note.titled", n, "me"))
    expect(await written(db, () => setItemTitle(env, n, ""))).toEqual(one("note.titled", n, "me"))
    expect(await written(db, () => setItemTag(env, n, "bug"))).toEqual(one("note.tagged", n, "me"))
    expect(await written(db, () => addComment(env, n, "More", "me"))).toEqual(one("note.commented", n, "me"))
    // A status with a note: the note goes on as a comment, but it's one change and one event.
    expect(await written(db, () => setItemStatus(env, n, "wont_do", "me", "Not now"))).toEqual(one("note.status", n, "me"))
    expect(db.prepare(`SELECT body FROM feedback_comments WHERE item_id = ? ORDER BY id`).all(n)).toEqual([{ body: "More" }, { body: "Not now" }])
    // A bare status change leaves the thread where it is in the list (as before #153); a note with it moves it up.
    db.prepare(`UPDATE feedback_threads SET updated_at = 1 WHERE id = ?`).run(thread)
    await setItemStatus(env, n, "seen", "me")
    expect(db.prepare(`SELECT updated_at FROM feedback_threads WHERE id = ?`).get(thread)).toEqual({ updated_at: 1 })
    await setItemStatus(env, n, "addressed", "me", "Done")
    expect((db.prepare(`SELECT updated_at FROM feedback_threads WHERE id = ?`).get(thread) as { updated_at: number }).updated_at).toBeGreaterThan(1)
    expect(await written(db, () => moveItem(env, n, { projectId: "q" }))).toEqual(one("note.moved", n, "me", "q"))
    expect(await written(db, () => deleteItem(env, n))).toEqual(one("note.deleted", n, "me", "q"))
    expect(await written(db, () => restoreItem(env, n))).toEqual(one("note.restored", n, "me", "q"))
  })

  it("quick notes: added to the Inbox (no project), then filed by Norte", async () => {
    const { db, env } = setup()
    let id = 0
    expect(await written(db, async () => (id = (await addQuickItem(env, "Something", "c1")).itemId))).toEqual(one("note.added", id, "me", null))
    // A retry with the same clientId adds nothing.
    expect(await written(db, () => addQuickItem(env, "Something", "c1"))).toEqual([])
    expect(await written(db, () => routeQuickItem(env, id, offline))).toEqual(one("note.filed", id, "norte", null))
    const ev = await written(db, async () => {
      const q = await addQuickItem(env, "Another", "c2")
      await moveItem(env, q.itemId, { projectId: "p" }, fetch, { onlyIfPending: true })
    })
    expect(ev.map((e) => [e.kind, e.actor, e.project_id])).toEqual([
      ["note.added", "me", null],
      ["note.moved", "norte", "p"],
    ])
  })

  it("model titles and tags, by Norte", async () => {
    const { db, env } = setup()
    const thread = (await createThread(env, { description: "A thread about login", project: "p" })).thread.id
    expect(await written(db, () => autoTitleThread(env, thread, reply("Login")))).toEqual(one("thread.updated", thread, "norte"))
    const n = await addItem(env, thread, "Login is slow", "me")
    expect(await written(db, () => autoTitleItem(env, n, reply("Slow login")))).toEqual(one("note.titled", n, "norte"))
    expect(await written(db, () => autoTagItem(env, n, jev("bug")))).toEqual(one("note.tagged", n, "norte"))
    // The same tag again changes nothing, so it logs nothing.
    expect(await written(db, () => autoTagItem(env, n, jev("bug")))).toEqual([])
  })

  it("the agent's note actions, and seen marks once per thread", async () => {
    const { db, env } = setup()
    const thread = (await createThread(env, { title: "T", project: "p" })).thread.id
    const a = await addItem(env, thread, "One", "me")
    const b = await addItem(env, thread, "Two", "me")
    await addComment(env, a, "And", "me")
    expect(await written(db, () => markSeenByAgent(env, thread))).toEqual(one("thread.seen", thread, "agent"))
    expect(await written(db, () => markSeenByAgent(env, thread))).toEqual([])
    // Only a new comment to mark: still one event.
    await addComment(env, b, "More", "me")
    expect(await written(db, () => markSeenByAgent(env, thread))).toEqual(one("thread.seen", thread, "agent"))
    expect(await written(db, () => addComment(env, a, "On it", "agent", "a"))).toEqual(one("note.commented", a, "agent"))
    expect(await written(db, () => markSeenByMe(env, thread))).toEqual(one("thread.seen", thread, "me"))
    expect(await written(db, () => setItemStatus(env, a, "in_progress", "agent", "On it"))).toEqual(one("note.status", a, "agent"))
    expect(await written(db, () => setItemStatuses(env, [{ id: a, status: "addressed" }, { id: b, status: "seen", link: { provider: "url", kind: "other", url: "https://example.com" } }]))).toEqual([
      ...one("note.status", a, "agent"),
      ...one("note.status", b, "agent"),
    ])
    expect(await written(db, () => addItemLink(env, a, { provider: "url", kind: "other", url: "https://example.com/2" }))).toEqual(one("note.linked", a, "agent"))
    // A note deleted between setItemStatuses' read and its write: the status update misses, so no event.
    const batch = env.DB.batch.bind(env.DB)
    env.DB.batch = (async (stmts: D1PreparedStatement[]) => {
      db.prepare(`UPDATE feedback_items SET deleted_at = 1 WHERE id = ?`).run(b)
      env.DB.batch = batch
      return batch(stmts)
    }) as typeof env.DB.batch
    expect(await written(db, () => setItemStatuses(env, [{ id: b, status: "wont_do" }]))).toEqual([])
    expect(await written(db, () => setItemStatus(env, b, "addressed", "agent"))).toEqual([])
    // Only the user's own notes can be edited: an agent's note stays as it is, with no event.
    const mine = await addItem(env, thread, "x", "agent", "a")
    expect(await written(db, () => editItem(env, mine, "edit"))).toEqual([])
  })
})

describe("GET /api/changes", () => {
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
  async function app() {
    const { db, DB, counter } = fakeD1()
    const env = { DB, VIEWER: { person: "me", userId: null }, DEV_MODE: "true", BETTER_AUTH_SECRET: "x".repeat(40), ALLOWED_GITHUB: "x", EMAIL_FROM: "x <x@example.com>" } as unknown as Env
    const get = async (path: string) => {
      const res = await worker.fetch(new Request(`http://localhost${path}`), env, ctx)
      return { status: res.status, body: (await res.json()) as ChangesPage & { error?: string } }
    }
    const post = async (path: string, body: unknown) => {
      const res = await worker.fetch(new Request(`http://localhost${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), env, ctx)
      return { status: res.status, body: (await res.json()) as Record<string, unknown> }
    }
    migrate(db)
    db.exec(`INSERT INTO projects (id, person, name, created_at, last_activity_at) VALUES ('p', 'me', 'P', 1, 1), ('q', 'me', 'Q', 1, 1)`)
    return { db, env, get, post, counter }
  }

  it("pages through events after a cursor, oldest first", async () => {
    const { db, env, get } = await app()
    for (const id of [1, 2, 3]) card(db, id)
    card(db, 4, "q")
    const start = await get("/api/changes")
    expect(start.body).toEqual({ events: [], cursor: 0, more: false })
    for (const id of [1, 2, 3, 4]) await answerCard(env, id, { choice: "Yes", via: "tap" })

    const p1 = await get(`/api/changes?after=${start.body.cursor}&limit=3`)
    expect(p1.body.events.map((e) => [e.kind, e.subjectId])).toEqual([
      ["card.answered", 1],
      ["card.answered", 2],
      ["card.answered", 3],
    ])
    expect(p1.body.more).toBe(true)
    expect(p1.body.events[0]).toMatchObject({ projectId: "p", actor: "me" })
    const p2 = await get(`/api/changes?after=${p1.body.cursor}&limit=3`)
    expect(p2.body.events.map((e) => e.subjectId)).toEqual([4])
    expect(p2.body.more).toBe(false)
    const p3 = await get(`/api/changes?after=${p2.body.cursor}`)
    expect(p3.body).toEqual({ events: [], cursor: p2.body.cursor, more: false })
    // Without `after`, the current cursor to follow from.
    expect((await get("/api/changes")).body.cursor).toBe(p2.body.cursor)
  })

  it("filters by project and kind, and refuses a bad cursor", async () => {
    const { db, env, get } = await app()
    card(db, 1)
    card(db, 2, "q")
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    await answerCard(env, 2, { choice: "Yes", via: "tap" })
    await setPriority(env, 1, "high")
    expect((await get("/api/changes?after=0&project=q")).body.events.map((e) => e.subjectId)).toEqual([2])
    expect((await get("/api/changes?after=0&kind=card.priority")).body.events.map((e) => e.kind)).toEqual(["card.priority"])
    expect((await get("/api/changes?after=0&kind=card")).body.events).toHaveLength(3)
    expect((await get("/api/changes?after=-1")).status).toBe(400)
    expect((await get("/api/changes?after=abc")).status).toBe(400)
  })

  it("only returns the signed-in person's events", async () => {
    const { db, env, get } = await app()
    card(db, 1)
    db.exec(`INSERT INTO events (person, project_id, kind, subject_id, actor, at) VALUES ('someone-else', 'x', 'card.answered', 99, 'me', 1)`)
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    const r = await get("/api/changes?after=0")
    expect(r.body.events.map((e) => e.subjectId)).toEqual([1])
    expect(events(db).every((e) => e.person === "me" || e.subject_id === 99)).toBe(true)
  })

  it("is one query", async () => {
    const { get, counter } = await app()
    counter.queries = 0
    await get("/api/changes?after=0")
    expect(counter.queries).toBe(1)
  })

  it("says reset for a cursor from another database or older than the pruned log, in the same one query", async () => {
    const { db, env, get, counter } = await app()
    for (const id of [1, 2, 3, 4]) card(db, id)
    for (const id of [1, 2, 3, 4]) await answerCard(env, id, { choice: "Yes", via: "tap" }) // events 1..4
    counter.queries = 0
    // Newer than the newest event: not ours.
    expect((await get("/api/changes?after=900")).body).toEqual({ events: [], cursor: 4, more: false, reset: true })
    expect(counter.queries).toBe(1)
    // Events 1 and 2 pruned: a cursor at 1 or 2 still follows on from 3; 0 means "from the start".
    db.exec(`DELETE FROM events WHERE id <= 2`)
    expect((await get("/api/changes?after=2")).body.events.map((e) => e.id)).toEqual([3, 4])
    expect((await get("/api/changes?after=0")).body.reset).toBeUndefined()
    db.exec(`DELETE FROM events WHERE id <= 3`)
    expect((await get("/api/changes?after=2")).body).toEqual({ events: [], cursor: 4, more: false, reset: true })
    // The newest cursor is not stale, with or without filters that match nothing.
    expect((await get("/api/changes?after=4&project=q")).body).toEqual({ events: [], cursor: 4, more: false })
  })

  it("a send repeated with the same clientId (#154's once) logs one event; a comment on a deleted note logs none", async () => {
    const { db, env, post } = await app()
    card(db, 1)
    const thread = (await createThread(env, { title: "T", project: "p" })).thread.id
    const kinds = () => (db.prepare(`SELECT kind FROM events ORDER BY id`).all() as { kind: string }[]).map((e) => e.kind)
    const base = kinds().length
    for (let i = 0; i < 2; i++) {
      expect((await post("/api/cards/1/note", { body: "hm", clientId: "n1" })).status).toBe(200)
      expect((await post(`/api/feedback/${thread}/items`, { body: "Login is slow", clientId: "i1" })).status).toBe(200)
    }
    const item = (db.prepare(`SELECT id FROM feedback_items WHERE body = 'Login is slow'`).all() as { id: number }[])
    expect(item).toHaveLength(1)
    for (let i = 0; i < 2; i++) expect((await post(`/api/feedback/items/${item[0].id}/comments`, { body: "More", clientId: "c1" })).status).toBe(200)
    expect(kinds().slice(base)).toEqual(["card.note", "note.added", "note.commented"])
    await deleteItem(env, item[0].id)
    const before = kinds().length
    expect((await post(`/api/feedback/items/${item[0].id}/comments`, { body: "Late", clientId: "c2" })).status).toBe(404)
    expect(kinds().length).toBe(before)
  })

  it("accepts known kinds only, and at most 20", async () => {
    const { get } = await app()
    expect((await get("/api/changes?after=0&kind=card,note.added,thread")).status).toBe(200)
    const bad = await get("/api/changes?after=0&kind=card.nope")
    expect(bad.status).toBe(400)
    expect(bad.body.error).toContain("card.nope")
    // 49+ values used to go over D1's 100 bound-parameter limit and fail with a 500.
    const many = Array.from({ length: 49 }, (_, i) => (i % 2 ? "card.answered" : "card.x" + i)).join(",")
    expect((await get(`/api/changes?after=0&kind=${many}`)).status).toBe(400)
    const tooMany = ["card", "note", "thread", "card.created", "card.merged", "card.updated", "card.linked", "card.answered", "card.declined", "card.undone", "card.deferred", "card.undeferred", "card.priority", "card.note", "card.note_removed", "card.needs_info", "card.context_added", "card.delivered", "card.picked_up", "card.withdrawn", "card.defaulted"]
    expect((await get(`/api/changes?after=0&kind=${tooMany.join(",")}`)).status).toBe(400)
    expect((await get(`/api/changes?after=0&kind=${tooMany.slice(0, 20).join(",")}`)).status).toBe(200)
  })
})

describe("hot paths: no extra D1 round trip (#83)", () => {
  // Measured on main without the event log: GET /api/home 7 queries in 1 round trip. Answering was 7 queries in 7;
  // since #154 (a card read before each answer, refuseClosed) main is 9 queries in 9.
  it("GET /api/home and answering", async () => {
    const { db, DB, counter } = fakeD1()
    const env = { DB, VIEWER: { person: "me", userId: null }, DEV_MODE: "true", BETTER_AUTH_SECRET: "x".repeat(40), ALLOWED_GITHUB: "x", EMAIL_FROM: "x <x@example.com>" } as unknown as Env
    const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
    migrate(db)
    await worker.fetch(new Request("http://localhost/api/home"), env, ctx) // a warm isolate
    db.exec(`INSERT INTO projects (id, person, name, created_at, last_activity_at) VALUES ('p', 'me', 'P', 1, 1)`)
    card(db, 1)

    counter.queries = counter.calls = 0
    expect((await worker.fetch(new Request("http://localhost/api/home"), env, ctx)).status).toBe(200)
    expect(counter).toEqual({ queries: 6, calls: 1 })

    counter.queries = counter.calls = 0
    const res = await worker.fetch(
      new Request("http://localhost/api/cards/1/answer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ choice: "Yes", via: "tap" }) }),
      env,
      ctx,
    )
    expect(res.status).toBe(200)
    expect(((await res.json()) as { status: string }).status).toBe("answered")
    // 9 queries (the event row replaces a second relations read) plus the old answer's images going (#91), in 6 round trips.
    expect(counter).toEqual({ queries: 10, calls: 6 })
    expect(events(db).map((e) => e.kind)).toEqual(["card.answered"])
  })
})

describe("pruning", () => {
  it("drops events older than 30 days in the scheduler's one batch", async () => {
    const { db, env, counter } = setup()
    const t = Date.now()
    db.prepare(`INSERT INTO events (person, project_id, kind, subject_id, actor, at) VALUES ('me', 'p', 'card.answered', 1, 'me', ?), ('me', 'p', 'card.answered', 2, 'me', ?)`).run(
      t - EVENTS_KEEP_MS - 1000,
      t - EVENTS_KEEP_MS + 60_000,
    )
    counter.calls = 0
    await expireDefaults(env)
    expect(counter.calls).toBe(1)
    expect(events(db).map((e) => e.subject_id)).toEqual([2])
    // Ids keep growing after a prune (AUTOINCREMENT), so a cursor never sees an old id again.
    db.exec(`DELETE FROM events`)
    card(db, 3)
    await answerCard(env, 3, { choice: "Yes", via: "tap" })
    expect((events(db)[0].id as number) > 2).toBe(true)
  })
})

describe("MCP check since", () => {
  async function mcp(scopes = MCP_SCOPE_IDS as readonly string[]) {
    const s = setup()
    const server = buildServer(s.env, { name: "test", scopes: new Set(scopes) }, { waitUntil() {} } as unknown as ExecutionContext)
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: "t", version: "1" })
    await Promise.all([server.connect(a), client.connect(b)])
    const check = async (args: Record<string, unknown>) => ((await client.callTool({ name: "check", arguments: args })) as { content: { text: string }[] }).content[0].text
    return { ...s, check }
  }
  const cursorOf = (text: string) => Number(/Cursor: (\d+)/.exec(text)![1])

  it("gives a cursor, then lists what changed after it", async () => {
    const { db, env, check } = await mcp()
    card(db, 1)
    card(db, 2)
    card(db, 3, "q")
    const first = await check({ project: "p" })
    expect(first).toContain("Cursor: 0.")
    expect(first).not.toContain("Changes since")
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    await withdrawCard(env, 2, "not needed", "a")
    await answerCard(env, 3, { choice: "Yes", via: "tap" })
    const thread = (await createThread(env, { title: "T", project: "p" })).thread.id
    await addItem(env, thread, "Login is slow", "me")
    const r = await check({ project: "p", since: 0 })
    expect(r).toContain("## Changes since 0 (4)")
    expect(r).toContain(`card #1 [p] answered by the user: "Card 1?"`)
    expect(r).toContain(`card #2 [p] withdrawn by an agent: "Card 2?"`)
    expect(r).toContain(`[p] added by the user: "Login is slow"`)
    expect(r).not.toContain("card #3") // another project
    expect(r).not.toContain("delivered") // this check's own pickup isn't news
    const next = cursorOf(r)
    expect(next).toBeGreaterThan(0)
    expect(await check({ project: "p", since: next })).toContain(`No changes since ${next}.`)
  })

  it("tells the agent when its cursor is out of date", async () => {
    const { db, env, check } = await mcp()
    card(db, 1)
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    const r = await check({ project: "p", since: 500 })
    expect(r).toContain("Cursor is out of date; use the new one.")
    expect(cursorOf(r)).toBe(2) // 1: answered, 2: this check delivered it
    expect(await check({ project: "p", since: cursorOf(r) })).toContain("No changes since 2.")
  })

  it("leaves out notes for a connection without the feedback scope", async () => {
    const { db, env, check } = await mcp(MCP_SCOPE_IDS.filter((s) => s !== "feedback"))
    card(db, 1)
    const thread = (await createThread(env, { title: "T", project: "p" })).thread.id
    await addItem(env, thread, "Login is slow", "me")
    await answerCard(env, 1, { choice: "Yes", via: "tap" })
    const r = await check({ project: "p", since: 0 })
    expect(r).toContain("card #1 [p] answered")
    expect(r).not.toContain("Login is slow")
    expect(r).not.toContain("thread #")
    expect(r).not.toContain("note ")
  })
})
