import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { ensureGeneralThread, upsertProject } from "./cards"
import type { Env } from "./env"
import { addItem, createThread, getThread, listThreads, updateThread } from "./feedback"
import { addQuickItem, inboxThreadId, itemPlacement, moveItem, parseRoute, projectNamedIn, ROUTE_MODEL, routePrompt, routeQuickItem } from "./routing"
import { search } from "./search"
import { fakeD1 } from "./test/fake-d1"

// The model is always mocked here: no network, no key.
function setup(key = "test-key") {
  const { db, counter, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  return { db, counter, env: { DB, VIEWER: { person: "me", userId: null }, OPENROUTER_API_KEY: key } as unknown as Env }
}
/** A fetch that answers routing calls with `route` and title calls with `title`. */
const model = (route: string | (() => Response), title = "A short title") =>
  vi.fn(async (_url: string, init: RequestInit) => {
    const sys = JSON.parse(init.body as string).messages[0].content as string
    if (sys.startsWith("You file feedback")) return typeof route === "function" ? route() : new Response(JSON.stringify({ choices: [{ message: { content: route } }] }))
    return new Response(JSON.stringify({ choices: [{ message: { content: title } }] }))
  }) as unknown as typeof fetch

async function world(env: Env) {
  await upsertProject(env, { project: "norte", name: "Norte", description: "Phone app where agents' questions wait for the user" })
  await upsertProject(env, { project: "cancha", name: "Cancha", description: "Amateur tournaments" })
  const old = await createThread(env, { title: "Old thread", project: "norte" })
  const latest = await createThread(env, { title: "Week two", project: "norte" })
  return { old: old.thread.id, latest: latest.thread.id }
}
const where = async (env: Env, itemId: number) => (await itemPlacement(env, itemId))!

describe("quick feedback routing (#32)", () => {
  it("parses only projects and threads it was given", () => {
    const ps = [{ id: "norte", name: "Norte", description: null, threads: [{ id: 3, title: "t" }] }]
    expect(parseRoute('{"project":"norte","thread":3,"confidence":0.9}', ps)).toEqual({ projectId: "norte", threadId: 3, confidence: 0.9 })
    expect(parseRoute('```json\n{"project":"norte","thread":99,"confidence":0.8}\n```', ps)).toEqual({ projectId: "norte", threadId: null, confidence: 0.8 })
    expect(parseRoute('{"project":"made-up","thread":null,"confidence":1}', ps)).toBeNull()
    expect(parseRoute("no idea", ps)).toBeNull()
  })

  it("files into the Inbox at once as pending, with no model call (AC1)", async () => {
    const { env } = setup()
    const { itemId, threadId } = await addQuickItem(env, "The keyboard should stay open")
    const p = await where(env, itemId)
    expect(p).toMatchObject({ inbox: true, pending: true, threadId })
    const t = (await getThread(env, threadId))!
    expect(t.thread.isInbox).toBe(true)
    // Not listed anywhere while it is being routed (#164): it shows up once, where it is filed.
    expect(t.items).toEqual([])
    expect(t.thread.itemCount).toBe(0)
    // The Inbox is made once and reused.
    expect((await addQuickItem(env, "another")).threadId).toBe(threadId)
  })

  it("a clear case lands in the project's General thread when no topic thread fits (AC1)", async () => {
    const { env } = setup()
    const w = await world(env)
    const { itemId } = await addQuickItem(env, "The answer screen is slow")
    const f = model('{"project":"norte","thread":null,"confidence":0.95}', "Answer screen is slow")
    await routeQuickItem(env, itemId, f)
    const p = await where(env, itemId)
    expect(p).toMatchObject({ inbox: false, pending: false, projectId: "norte", threadTitle: "General" })
    expect(p.threadId).not.toBe(w.latest)
    const calls = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls
    const body = JSON.parse(calls[0][1].body as string)
    expect(body.model).toBe(ROUTE_MODEL)
    // The model sees each project's description and its open threads.
    expect(body.messages[1].content).toContain("Amateur tournaments")
    expect(body.messages[1].content).toContain('"Week two"')
    const item = (await getThread(env, p.threadId))!.items.at(-1)!
    expect(item.filing).toBe(false)
    expect(item.title).toBe("Answer screen is slow")
  })

  it("a filed note is never listed in the Inbox on the way (#164)", async () => {
    const { env } = setup()
    await world(env)
    const { itemId, threadId: inbox } = await addQuickItem(env, "The answer screen is slow")
    const inboxCount = async () => (await listThreads(env)).find((t) => t.isInbox)!.itemCount
    expect(await inboxCount()).toBe(0)
    await routeQuickItem(env, itemId, model('{"project":"norte","thread":null,"confidence":0.95}', "Answer screen is slow"))
    expect(await inboxCount()).toBe(0)
    expect((await getThread(env, inbox))!.items).toEqual([])
    const p = await where(env, itemId)
    expect((await getThread(env, p.threadId))!.items.map((i) => i.id)).toContain(itemId)
    // No place found: now it is in the Inbox.
    const vague = await addQuickItem(env, "Something about a thing")
    await routeQuickItem(env, vague.itemId, model("no idea"))
    expect(await inboxCount()).toBe(1)
  })

  it("uses a thread the model names when it fits", async () => {
    const { env } = setup()
    const w = await world(env)
    const { itemId } = await addQuickItem(env, "More on the old thing")
    await routeQuickItem(env, itemId, model(`{"project":"norte","thread":${w.old},"confidence":0.9}`))
    expect((await where(env, itemId)).threadId).toBe(w.old)
  })

  it("a note for a project with no matching thread lands in its General thread (#94)", async () => {
    const { env } = setup()
    await world(env)
    const { itemId } = await addQuickItem(env, "Brackets should show byes")
    await routeQuickItem(env, itemId, model('{"project":"cancha","thread":null,"confidence":0.9}', "Show byes in brackets"))
    const p = await where(env, itemId)
    expect(p).toMatchObject({ projectId: "cancha", inbox: false, threadTitle: "General" })
    expect((await getThread(env, p.threadId))!.thread).toMatchObject({ isGeneral: true, projectId: "cancha" })
    // Not a second thread the next time.
    const again = await addQuickItem(env, "Brackets need seeds")
    await routeQuickItem(env, again.itemId, model('{"project":"cancha","thread":null,"confidence":0.9}'))
    expect((await where(env, again.itemId)).threadId).toBe(p.threadId)
    expect((await listThreads(env, { projectId: "cancha" })).length).toBe(1)
  })

  it("low confidence, a failing model, no key or no projects all leave it in the visible Inbox", async () => {
    const cases: [string, Env, typeof fetch][] = [];
    for (const [name, key, f] of [
      ["unsure", "k", model('{"project":"norte","thread":null,"confidence":0.3}')],
      ["http error", "k", model(() => new Response("boom", { status: 500 }))],
      ["offline", "k", vi.fn(async () => { throw new Error("offline") }) as unknown as typeof fetch],
      ["garbage", "k", model("I think it is Norte")],
      ["no key", "", model('{"project":"norte","thread":null,"confidence":1}')],
    ] as const) {
      const { env } = setup(key)
      await world(env)
      cases.push([name, env, f])
    }
    for (const [name, env, f] of cases) {
      const { itemId } = await addQuickItem(env, "Something about a thing")
      await routeQuickItem(env, itemId, f)
      const p = await where(env, itemId)
      expect(p.inbox, name).toBe(true)
      expect(p.pending, name).toBe(false) // never stuck on "Filing…"
    }
    const { env } = setup()
    const { itemId } = await addQuickItem(env, "no projects exist")
    await routeQuickItem(env, itemId, model('{"project":"norte","thread":null,"confidence":1}'))
    expect((await where(env, itemId)).inbox).toBe(true)
  })

  it("a note whose background work was lost stops saying Filing… after a while", async () => {
    const { env, db } = setup()
    const { itemId, threadId } = await addQuickItem(env, "lost")
    db.prepare(`UPDATE feedback_items SET created_at = created_at - 600000 WHERE id = ?`).run(itemId)
    expect((await where(env, itemId)).pending).toBe(false)
    expect((await getThread(env, threadId))!.items[0].filing).toBe(false)
  })

  it("Move: to a thread, or to a project's General thread, and search follows (AC2)", async () => {
    const { env } = setup()
    const w = await world(env)
    const { itemId, threadId } = await addQuickItem(env, "Zebrafish idea for brackets")
    await routeQuickItem(env, itemId, model("nonsense"))
    expect((await where(env, itemId)).inbox).toBe(true)

    expect(await moveItem(env, itemId, { threadId: w.old })).toBe(w.old)
    expect((await getThread(env, threadId))!.items).toHaveLength(0)
    expect((await getThread(env, w.old))!.items.map((i) => i.id)).toContain(itemId)
    const hits = await search(env, { q: "zebrafish" })
    expect(hits.feedback.some((h) => h.threadId === w.old)).toBe(true)

    // A project alone means its General thread.
    const general = (await listThreads(env, { projectId: "norte" })).find((t) => t.isGeneral)!.id
    expect(await moveItem(env, itemId, { projectId: "norte" })).toBe(general)
    expect(await moveItem(env, itemId, { threadId: 99999 })).toBeNull()
    expect(await moveItem(env, 99999, { threadId: w.old })).toBeNull()
    // The router never overrides a manual move: once the note isn't pending, it leaves it alone.
    expect(await moveItem(env, itemId, { threadId: w.old }, fetch, { onlyIfPending: true })).toBeNull()
  })

  it("keeps D1 queries to a fixed handful per request (free plan: 50)", async () => {
    const { env, counter } = setup()
    await world(env)
    counter.queries = 0
    const { itemId } = await addQuickItem(env, "count the queries")
    const sync = counter.queries
    await routeQuickItem(env, itemId, model('{"project":"norte","thread":null,"confidence":0.9}'))
    expect(sync).toBeLessThanOrEqual(6)
    expect(counter.queries - sync).toBeLessThanOrEqual(15)
    await addItem(env, (await where(env, itemId)).threadId, "x", "me")
  })

  describe("follow-ups from review (#63)", () => {
    it("comments follow a moved note in search", async () => {
      const { env, db } = setup()
      const w = await world(env)
      const { itemId } = await addQuickItem(env, "Needs a zebra")
      await db.prepare(`INSERT INTO feedback_comments (item_id, author, body, created_at) VALUES (?, 'agent', 'giraffe reply', 1)`).run(itemId)
      expect((await moveItem(env, itemId, { threadId: w.latest }))).toBe(w.latest)
      const hit = db.prepare(`SELECT parent FROM search_index WHERE kind = 'comment' AND search_index MATCH 'giraffe'`).get() as { parent: string }
      expect(hit.parent).toBe(String(w.latest))
    })

    it("two first notes make one Inbox, and the database allows only one", async () => {
      const { env, db } = setup()
      const [a, b] = await Promise.all([inboxThreadId(env), inboxThreadId(env)])
      expect(a).toBe(b)
      expect(() => db.prepare(`INSERT INTO feedback_threads (person, title, is_inbox, created_at, updated_at) VALUES ('me', 'Inbox', 1, 1, 1)`).run()).toThrow()
    })

    it("moving to a project twice uses its one General thread", async () => {
      const { env } = setup()
      await upsertProject(env, { project: "cancha", name: "Cancha" })
      const x = await addQuickItem(env, "one")
      const y = await addQuickItem(env, "two")
      const [t1, t2] = await Promise.all([moveItem(env, x.itemId, { projectId: "cancha" }), moveItem(env, y.itemId, { projectId: "cancha" })])
      expect(t1).toBe(t2)
      expect((await listThreads(env, { projectId: "cancha" })).length).toBe(1)
    })

    it("cuts long descriptions and thread titles in the routing prompt", () => {
      const p = routePrompt("note", [{ id: "n", name: "Norte", description: "d".repeat(5000), threads: [{ id: 1, title: "t".repeat(5000) }] }])
      expect(p.length).toBeLessThan(600)
    })

    it("a retry with the same client id files the note once and doesn't route it again", async () => {
      const { env } = setup()
      const first = await addQuickItem(env, "Retry me", "req-1")
      const again = await addQuickItem(env, "Retry me", "req-1")
      expect(first.created).toBe(true)
      expect(again).toEqual({ itemId: first.itemId, threadId: first.threadId, created: false })
      // Listed once routing is done (#164); no model answer here, so it stays in the Inbox.
      await routeQuickItem(env, first.itemId, model("no idea"))
      expect((await getThread(env, first.threadId))!.items.length).toBe(1)
      expect((await addQuickItem(env, "Retry me", "req-2")).created).toBe(true)
    })

    it("a router move refused by the manual-move guard leaves the other project alone", async () => {
      const { env } = setup()
      await upsertProject(env, { project: "cancha", name: "Cancha" })
      const { itemId } = await addQuickItem(env, "Brackets need seeds")
      const manual = await moveItem(env, itemId, { projectId: "cancha" }) // the user moves it first
      expect(manual).toBeTruthy()
      await upsertProject(env, { project: "norte", name: "Norte" })
      expect(await moveItem(env, itemId, { projectId: "norte" }, fetch, { onlyIfPending: true })).toBeNull()
      expect((await listThreads(env, { projectId: "norte" })).every((t) => t.itemCount === 0)).toBe(true)
    })
  })

  describe("General thread per project (#94)", () => {
    it("a new project gets exactly one General thread, listed first", async () => {
      const { env } = setup()
      await upsertProject(env, { project: "cancha", name: "Cancha" })
      await upsertProject(env, { project: "cancha", name: "Cancha" }) // again: still one
      await createThread(env, { title: "Sprint", project: "cancha" })
      const ts = await listThreads(env, { projectId: "cancha" })
      expect(ts.filter((t) => t.isGeneral)).toHaveLength(1)
      expect(ts[0]).toMatchObject({ title: "General", isGeneral: true })
    })

    it("General can't be closed, and a closed one is reopened when a note needs it", async () => {
      const { env, db } = setup()
      await upsertProject(env, { project: "cancha", name: "Cancha" })
      const g = (await listThreads(env, { projectId: "cancha" })).find((t) => t.isGeneral)!
      expect((await updateThread(env, g.id, { status: "closed" }))!.thread.status).toBe("open")
      db.exec(`UPDATE feedback_threads SET status = 'closed' WHERE id = ${g.id}`)
      expect(await ensureGeneralThread(env, "cancha")).toBe(g.id)
      expect((await getThread(env, g.id))!.thread.status).toBe("open")
    })

    it("the migration backfills a General thread for each existing project", () => {
      const { db } = fakeD1()
      const files = readdirSync("migrations").sort()
      const upTo = files.findIndex((f) => f.startsWith("0020_"))
      for (const f of files.slice(0, upTo)) db.exec(readFileSync(join("migrations", f), "utf8"))
      db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('a', 'A', 1, 1), ('b', 'B', 1, 1)`)
      db.exec(readFileSync(join("migrations", files[upTo]), "utf8"))
      const rows = db.prepare(`SELECT project_id FROM feedback_threads WHERE is_general = 1 ORDER BY project_id`).all() as { project_id: string }[]
      expect(rows.map((r) => r.project_id)).toEqual(["a", "b"])
    })

    it("the model is only offered topic threads, not General", async () => {
      const { env } = setup()
      await world(env)
      const f = model('{"project":"norte","thread":null,"confidence":0.9}')
      const { itemId } = await addQuickItem(env, "x")
      await routeQuickItem(env, itemId, f)
      const prompt = JSON.parse(((f as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit).body as string).messages[1].content as string
      expect(prompt).toContain("Week two")
      expect(prompt).not.toContain('"General"')
    })
  })
})

describe("voice notes: naming a project, and the title after (#139)", () => {
  const ps = [
    { id: "norte", name: "Norte", description: null, threads: [] },
    { id: "cancha", name: "Cancha", description: null, threads: [] },
  ]
  it("finds the one project a note names, ignoring case and accents", () => {
    expect(projectNamedIn("This is feedback for cancha: the table is slow", ps)?.id).toBe("cancha")
    expect(projectNamedIn("Para CANCHA, la tabla tarda", ps)?.id).toBe("cancha")
    expect(projectNamedIn("Norte and Cancha both need this", ps)).toBeNull()
    expect(projectNamedIn("the dark mode is too dark", ps)).toBeNull()
    expect(projectNamedIn("Canchas are wet", ps)).toBeNull() // whole words only
  })

  it("files a note that names a project even when the model fails", async () => {
    const { env } = setup()
    await world(env)
    const down = vi.fn(async () => new Response("boom", { status: 500 })) as unknown as typeof fetch
    const { itemId } = await addQuickItem(env, "This is for Cancha. The standings table is slow.")
    await routeQuickItem(env, itemId, down)
    expect((await where(env, itemId)).projectId).toBe("cancha")
  })

  it("files a named project even when the model picks another", async () => {
    const { env } = setup()
    await world(env)
    const { itemId } = await addQuickItem(env, "Para Cancha: la tabla tarda mucho")
    await routeQuickItem(env, itemId, model('{"project":"norte","thread":null,"confidence":0.9}'))
    expect((await where(env, itemId)).projectId).toBe("cancha")
  })

  it("titles a voice note after the transcript is in, from the transcript, with thinking off", async () => {
    const { env } = setup()
    await world(env)
    const calls: { sys: string; body: Record<string, unknown> }[] = []
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string)
      calls.push({ sys: body.messages[0].content, body })
      const sys = body.messages[0].content as string
      return new Response(JSON.stringify({ choices: [{ message: { content: sys.startsWith("You file feedback") ? '{"project":null,"thread":null,"confidence":0}' : "Standings table loads slowly" } }] }))
    }) as unknown as typeof fetch
    const text = "Um, so the standings table, it is really slow to load on my phone"
    const { itemId } = await addQuickItem(env, text)
    await routeQuickItem(env, itemId, f)
    const title = calls.find((c) => !c.sys.startsWith("You file feedback"))!
    expect(JSON.stringify(title.body.messages)).toContain(text)
    expect(title.body.reasoning).toEqual({ enabled: false })
    const row = (await env.DB.prepare(`SELECT title, title_source FROM feedback_items WHERE id = ?`).bind(itemId).first()) as { title: string; title_source: string }
    expect(row).toEqual({ title: "Standings table loads slowly", title_source: "auto" })
  })
})
