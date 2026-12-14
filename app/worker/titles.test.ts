import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import type { Env } from "./env"
import { addItem, createThread, editItem, getThread, setItemTitle } from "./feedback"
import { fakeD1 } from "./test/fake-d1"
import { search } from "./search"
import { autoTitleItem, backfillTitles, cleanTitle, fallbackTitle, TITLE_MODEL } from "./titles"

function setup(key: string | undefined = "test-key") {
  const { db, counter, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  return { db, counter, env: { DB, VIEWER: { person: "me", userId: null }, OPENROUTER_API_KEY: key } as unknown as Env }
}
const reply = (content: string, ok = true) =>
  vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: ok ? 200 : 500 })) as unknown as typeof fetch
const LONG = "I think the answer screen should keep the keyboard open after I send a voice note because otherwise I have to tap again and it is slow"

describe("titles", () => {
  it("cleans model output and builds a fallback", () => {
    expect(cleanTitle('"Keep keyboard open after voice notes."\nextra')).toBe("Keep keyboard open after voice notes")
    expect(cleanTitle("Title: **Faster answers**")).toBe("Faster answers")
    expect(cleanTitle("  ")).toBeNull()
    expect(fallbackTitle(LONG)).toBe("I think the answer screen should keep the…")
    expect(fallbackTitle("Short note")).toBe("Short note")
  })

  it("new items start with the fallback, then get the model title (AC1)", async () => {
    const { env } = setup()
    const t = await createThread(env, { title: "Norte v0" })
    const id = await addItem(env, t.thread.id, LONG, "me")
    let item = (await getThread(env, t.thread.id))!.items[0]
    expect(item.title).toBe(fallbackTitle(LONG))
    expect(item.titleSource).toBe("fallback")

    const f = reply('"Keep keyboard open after voice notes"')
    expect(await autoTitleItem(env, id, f)).toBe(true)
    const [, init] = (f as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]
    expect(JSON.parse(init.body as string).model).toBe(TITLE_MODEL)
    item = (await getThread(env, t.thread.id))!.items[0]
    expect(item.title).toBe("Keep keyboard open after voice notes")
    expect(item.titleSource).toBe("auto")
  })

  it("a failing or missing model leaves the fallback and never throws (AC1)", async () => {
    const { env } = setup()
    const t = await createThread(env, { title: "T" })
    const id = await addItem(env, t.thread.id, LONG, "me")
    expect(await autoTitleItem(env, id, reply("x", false))).toBe(false)
    expect(await autoTitleItem(env, id, vi.fn(async () => { throw new Error("offline") }) as unknown as typeof fetch)).toBe(false)
    expect(await autoTitleItem(setup(undefined).env, id)).toBe(false)
    expect((await getThread(env, t.thread.id))!.items[0].title).toBe(fallbackTitle(LONG))
  })

  it("a manual title is never overwritten, even after the body is edited (AC2)", async () => {
    const { env } = setup()
    const t = await createThread(env, { title: "T" })
    const id = await addItem(env, t.thread.id, LONG, "me")
    await setItemTitle(env, id, "My own title")
    expect(await autoTitleItem(env, id, reply("Model title"))).toBe(false)
    await editItem(env, id, LONG + " and more")
    expect(await autoTitleItem(env, id, reply("Model title"))).toBe(false)
    const item = (await getThread(env, t.thread.id))!.items[0]
    expect([item.title, item.titleSource]).toEqual(["My own title", "manual"])
    // An empty title hands it back to the model.
    expect(await setItemTitle(env, id, "")).toBe(true)
    expect(await autoTitleItem(env, id, reply("Model title"))).toBe(true)
  })

  it("an edited body is retitled", async () => {
    const { env } = setup()
    const t = await createThread(env, { title: "T" })
    const id = await addItem(env, t.thread.id, LONG, "me")
    await autoTitleItem(env, id, reply("Old title"))
    await editItem(env, id, "Totally different note about push notifications arriving late on my phone")
    expect((await getThread(env, t.thread.id))!.items[0].titleSource).toBe("fallback")
    await autoTitleItem(env, id, reply("Late push notifications"))
    expect((await getThread(env, t.thread.id))!.items[0].title).toBe("Late push notifications")
  })

  it("titles are searchable", async () => {
    const { env } = setup()
    const t = await createThread(env, { title: "T" })
    const id = await addItem(env, t.thread.id, LONG, "me")
    await autoTitleItem(env, id, reply("Zebra crossing wording"))
    const r = await search(env, { q: "zebra" })
    expect(r.feedback.map((h) => h.kind)).toEqual(["item"])
  })

  it("a thread started with no title gets one", async () => {
    const { env } = setup()
    const t = await createThread(env, { description: LONG })
    expect(t.thread.title).toBe(fallbackTitle(LONG))
  })

  it("backfill is batched within the free-plan query limit and moves on past failures", async () => {
    const { env, counter, db } = setup()
    const t = await createThread(env, { title: "T" })
    const ins = db.prepare(`INSERT INTO feedback_items (thread_id, author, body, status, created_at, updated_at) VALUES (?, 'me', ?, 'new', 1, 1)`)
    for (let i = 0; i < 25; i++) ins.run(t.thread.id, `${LONG} ${i}`)
    counter.queries = 0
    const first = await backfillTitles(env, { limit: 10 }, reply("Backfilled title"))
    expect(counter.queries).toBeLessThan(50)
    expect(first.titled).toBe(10)
    expect(first.next).not.toBeNull()
    let next: number | null = first.next
    let total = first.titled
    while (next) {
      const r = await backfillTitles(env, { limit: 10, after: next }, reply("Backfilled title"))
      total += r.titled
      next = r.next
    }
    expect(total).toBe(25)
    expect(db.prepare(`SELECT COUNT(*) n FROM feedback_items WHERE title_source = 'auto'`).get()).toEqual({ n: 25 })
    // A failing model still terminates and leaves a fallback title.
    db.prepare(`INSERT INTO feedback_items (thread_id, author, body, status, created_at, updated_at) VALUES (?, 'me', 'one more note', 'new', 1, 1)`).run(t.thread.id)
    const r = await backfillTitles(env, {}, reply("x", false))
    expect(r.failed).toHaveLength(1)
    expect(db.prepare(`SELECT title FROM feedback_items ORDER BY id DESC LIMIT 1`).get()).toEqual({ title: "one more note" })
  })
})
