import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { getAuth } from "./auth"
import { MEMBER_DAILY_UPLOADS, MONTHLY_UPLOADS_CAP, STORAGE_CAP_BYTES, usageDay } from "./attachments-quota"
import { DELETED_NOTE_KEEP_MS, PENDING_KEEP_MS, sweepAttachments } from "./attachments"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"
import { SAMPLE } from "./test/images"
import worker from "./index"

// Images (#91, #31), end to end: two real people signed in by magic link, their agents' keys, the app's API,
// the MCP server and a fake R2 bucket that counts every call. Access follows the card's project or the note's
// thread; every cost cap is checked before R2 is touched.

const ORIGIN = "http://localhost:5173"
const OWNER = "owner@example.com"
const GUEST = "guest@example.com"
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
let n = 0

/** An R2 bucket in memory. `list`, `head` and multipart throw: they must never be called. */
function fakeR2() {
  const store = new Map<string, Uint8Array>()
  const calls = { put: 0, get: 0, delete: 0 }
  let failPut = false
  const bucket = {
    async put(key: string, value: Uint8Array) {
      calls.put++
      if (failPut) throw new Error("R2 is down")
      store.set(key, new Uint8Array(value))
      return {}
    },
    async get(key: string) {
      calls.get++
      const b = store.get(key)
      return b ? { arrayBuffer: async () => b.slice().buffer, body: new Blob([b.slice()]).stream() } : null
    },
    async delete(keys: string | string[]) {
      calls.delete++
      for (const k of [keys].flat()) store.delete(k)
    },
    list: () => {
      throw new Error("R2 list must never be called")
    },
    head: () => {
      throw new Error("R2 head must never be called")
    },
    createMultipartUpload: () => {
      throw new Error("R2 multipart must never be called")
    },
  }
  return { bucket: bucket as unknown as R2Bucket, store, calls, setFailPut: (v: boolean) => (failPut = v) }
}

function setup() {
  const { db, DB } = fakeD1()
  db.exec(`CREATE TABLE _norte_migrations (name TEXT PRIMARY KEY, at INTEGER NOT NULL)`)
  for (const f of readdirSync("migrations").sort()) {
    db.exec(readFileSync(join("migrations", f), "utf8"))
    db.prepare(`INSERT INTO _norte_migrations (name, at) VALUES (?, 0)`).run(f)
  }
  const r2 = fakeR2()
  const env = {
    DB,
    ATTACHMENTS: r2.bucket,
    ATTACHMENTS_ENABLED: "true",
    BETTER_AUTH_SECRET: `attachments-test-${++n}-${"x".repeat(32)}`,
    ALLOWED_EMAILS: OWNER,
    ALLOWED_GITHUB: "someone",
    EMAIL_FROM: "Norte <norte@example.com>",
    DEV_MODE: "false",
  } as unknown as Env

  async function signIn(email: string) {
    const auth = getAuth(env, ORIGIN)
    let link = ""
    const log = vi.spyOn(console, "log").mockImplementation((m: string) => {
      link = String(m).match(/magic link for .*?: (\S+)/)?.[1] ?? link
    })
    await auth.handler(
      new Request(`${ORIGIN}/api/auth/sign-in/magic-link`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: ORIGIN },
        body: JSON.stringify({ email, callbackURL: "/" }),
      }),
    )
    log.mockRestore()
    if (!link) return null
    const res = await auth.handler(new Request(link, { redirect: "manual" }))
    return res.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .find((c) => c.includes("session_token"))!
  }

  const call = async (method: string, path: string, headers: Record<string, string>, body?: BodyInit) => {
    const res = await worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers, body }), env, ctx)
    const buf = new Uint8Array(await res.arrayBuffer())
    const text = new TextDecoder().decode(buf)
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      json = null
    }
    return { status: res.status, headers: res.headers, bytes: buf, json: json as never }
  }

  /** The app's API as one signed-in person. */
  const api = (cookie: string) => (method: string, path: string, body?: unknown) =>
    call(method, `/api${path}`, { Cookie: cookie, "Content-Type": "application/json" }, body === undefined ? undefined : JSON.stringify(body))

  /** Upload raw bytes like the phone does. */
  const upload = (cookie: string, bytes: Uint8Array, type = "image/png") =>
    call("POST", "/api/attachments", { Cookie: cookie, "Content-Type": type, "Content-Length": String(bytes.length) }, bytes)

  /** GET an image with a cookie, a bearer token, or nothing. */
  const view = (id: string, auth: { cookie?: string; bearer?: string } = {}, extra: Record<string, string> = {}) =>
    call("GET", `/api/attachments/${id}`, { ...(auth.cookie && { Cookie: auth.cookie }), ...(auth.bearer && { Authorization: `Bearer ${auth.bearer}` }), ...extra })

  const mcp = (key: string) => async (name: string, args: Record<string, unknown> = {}) => {
    const res = await worker.fetch(
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
      }),
      env,
      ctx,
    )
    const body = (await res.json()) as { result?: { isError?: boolean; content?: { type: string; text?: string; data?: string; mimeType?: string }[] } }
    const content = body.result?.content ?? []
    return { text: content.filter((c) => c.type === "text").map((c) => c.text).join("\n"), content, isError: !!body.result?.isError }
  }

  return { db, env, r2, signIn, api, upload, view, mcp }
}

const ASK = { project: "alpha", type: "question", ask: "Is the new header right?", why: "See the screenshot.", choices: ["Yes", "No"], default_action: "Keep it", kind: "design", effort: "tap" }
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))

/** Owner (the admin) and a guest (a member), each with an agent key; the owner's project `alpha` with a card and a notes thread. */
async function twoPeople() {
  const s = setup()
  const ownerCookie = (await s.signIn(OWNER))!
  const owner = s.api(ownerCookie)
  const ownerKey = ((await owner("POST", "/tokens", { name: "laptop" })).json as { token: string }).token
  await owner("POST", "/admin/invites", { email: GUEST })
  const guestCookie = (await s.signIn(GUEST))!
  const guest = s.api(guestCookie)
  const guestKey = ((await guest("POST", "/tokens", { name: "guest laptop" })).json as { token: string }).token
  const thread = ((await owner("POST", "/feedback", { title: "Alpha notes", project: "alpha" })).json as { thread: { id: number } }).thread
  return { ...s, ownerCookie, owner, ownerKey, guestCookie, guest, guestKey, thread }
}

afterEach(() => {
  delete (globalThis as { caches?: unknown }).caches
})

describe("images: who can see them (#91)", () => {
  it("follow the note's project: the owner and members see them, nobody else, through the app or an agent's key", async () => {
    const s = await twoPeople()
    const up = await s.upload(s.ownerCookie, SAMPLE.png(800, 600))
    expect(up.status).toBe(200)
    const img = up.json as { id: string; url: string; width: number; height: number; target: null }
    expect(img).toMatchObject({ url: `/api/attachments/${img.id}`, width: 800, height: 600, target: null })

    // Pending: only its uploader sees it, and only they can attach it.
    expect((await s.view(img.id, { cookie: s.ownerCookie })).status).toBe(200)
    expect((await s.view(img.id, { cookie: s.guestCookie })).status).toBe(404)
    const guestThread = ((await s.guest("POST", "/feedback", { title: "Mine" })).json as { thread: { id: number } }).thread
    expect((await s.guest("POST", `/feedback/${guestThread.id}/items`, { body: "stolen", attachments: [img.id] })).status).toBe(400)

    // On a note in alpha.
    const added = await s.owner("POST", `/feedback/${s.thread.id}/items`, { body: "", attachments: [img.id] })
    expect(added.status).toBe(200)
    const items = (added.json as { items: { id: number; body: string; attachments: { id: string }[] }[] }).items
    expect(items[0]).toMatchObject({ body: "Photo", attachments: [{ id: img.id }] })

    const got = await s.view(img.id, { cookie: s.ownerCookie })
    expect(got.status).toBe(200)
    expect(got.headers.get("Content-Type")).toBe("image/png")
    expect(got.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable")
    expect(got.headers.get("ETag")).toBe(`"${img.id}"`)
    expect(got.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect([...got.bytes]).toEqual([...SAMPLE.png(800, 600)])
    // The phone's copy is good forever: a revalidation reads nothing.
    const reads = s.r2.calls.get
    expect((await s.view(img.id, { cookie: s.ownerCookie }, { "If-None-Match": `"${img.id}"` })).status).toBe(304)
    expect(s.r2.calls.get).toBe(reads)

    // Not signed in, a bad token, the other person and their agent: nothing.
    expect((await s.view(img.id)).status).toBe(401)
    expect((await s.view(img.id, { bearer: "nope" })).status).toBe(401)
    expect((await s.view(img.id, { cookie: s.guestCookie })).status).toBe(404)
    expect((await s.view(img.id, { bearer: s.guestKey })).status).toBe(404)
    expect((await s.mcp(s.guestKey)("get_attachment", { id: img.id })).isError).toBe(true)
    // The owner's agent reads it with its key, and as MCP image content.
    expect((await s.view(img.id, { bearer: s.ownerKey })).status).toBe(200)
    const asImage = await s.mcp(s.ownerKey)("get_attachment", { id: img.id })
    expect(asImage.content[0]).toMatchObject({ type: "image", mimeType: "image/png", data: b64(SAMPLE.png(800, 600)) })
    const read = await s.mcp(s.ownerKey)("feedback_read", { thread_id: s.thread.id, mark_seen: false })
    expect(read.text).toContain(`${ORIGIN}/api/attachments/${img.id}`)

    // Shared: the member and their agent see it. Unshared: gone again.
    const shared = await s.owner("POST", "/projects/alpha/members", { email: GUEST })
    const guestPerson = (shared.json as { person: string; email: string }[]).find((m) => m.email === GUEST)!.person
    expect((await s.view(img.id, { cookie: s.guestCookie })).status).toBe(200)
    expect((await s.view(img.id, { bearer: s.guestKey })).status).toBe(200)
    await s.owner("DELETE", `/projects/alpha/members/${encodeURIComponent(guestPerson)}`)
    expect((await s.view(img.id, { cookie: s.guestCookie })).status).toBe(404)
    expect((await s.view(img.id, { bearer: s.guestKey })).status).toBe(404)
  })

  it("an agent attaches a screenshot to a card, Miguel sees it, answers with a photo, and the agent reads that photo", async () => {
    const s = await twoPeople()
    const agent = s.mcp(s.ownerKey)
    const asked = await agent("ask", { ...ASK, attachments: [{ data: b64(SAMPLE.webp(1600, 900)), content_type: "image/webp" }] })
    expect(asked.text).toMatch(/1 image attached/)
    const cardId = Number(asked.text.match(/#(\d+)/)![1])

    // On the card in the app.
    const card = (await s.owner("GET", `/cards/${cardId}`)).json as { card: { attachments: { id: string; target: string; width: number; createdBy: string }[] } }
    expect(card.card.attachments).toEqual([expect.objectContaining({ target: "card", width: 1600, createdBy: "agent" })])
    const shot = card.card.attachments[0].id
    expect((await s.view(shot, { cookie: s.ownerCookie })).status).toBe(200)
    expect((await s.view(shot, { cookie: s.guestCookie })).status).toBe(404)

    // Miguel answers with a photo only.
    const photo = (await s.upload(s.ownerCookie, SAMPLE.jpeg(1200, 1600), "image/jpeg")).json as { id: string }
    const answered = await s.owner("POST", `/cards/${cardId}/answer`, { via: "text", attachments: [photo.id] })
    expect(answered.status).toBe(200)
    expect((answered.json as { attachments: { target: string }[] }).attachments.map((a) => a.target)).toEqual(["card", "card_answer"])

    // The agent sees both in check and get_card, with absolute URLs, and fetches the photo with its key.
    const checked = await agent("check", { project: "alpha" })
    expect(checked.text).toContain(`[with the answer] id ${photo.id} ${ORIGIN}/api/attachments/${photo.id}`)
    expect((await agent("get_card", { card_id: cardId })).text).toContain(`[on the card] id ${shot}`)
    expect((await s.view(photo.id, { bearer: s.ownerKey })).status).toBe(200)

    // A new answer replaces the old one's photo: the object is deleted.
    const before = s.r2.store.size
    expect((await s.owner("POST", `/cards/${cardId}/answer`, { choice: "Yes" })).status).toBe(200)
    expect(s.r2.store.size).toBe(before - 1)
    expect((await s.view(photo.id, { cookie: s.ownerCookie })).status).toBe(404)
  })

  it("update_card adds images to a waiting card, keeps the old ones, and refuses other people's or answered cards", async () => {
    const s = await twoPeople()
    const agent = s.mcp(s.ownerKey)
    const cardId = Number((await agent("ask", { ...ASK, attachments: [{ data: b64(SAMPLE.png()), content_type: "image/png" }] })).text.match(/#(\d+)/)![1])
    const added = await agent("update_card", { card_id: cardId, attachments: [{ data: b64(SAMPLE.webp(800, 600)), content_type: "image/webp" }] })
    expect(added.text).toMatch(/1 image attached/)
    const card = (await s.owner("GET", `/cards/${cardId}`)).json as { card: { attachments: { target: string }[] } }
    expect(card.card.attachments).toHaveLength(2)

    // Another person's agent can't reach the card, and uploads nothing.
    const stored = s.r2.store.size
    expect((await s.mcp(s.guestKey)("update_card", { card_id: cardId, attachments: [{ data: b64(SAMPLE.png()), content_type: "image/png" }] })).text).toMatch(/not found/)
    expect(s.r2.store.size).toBe(stored)

    // Once answered, no more images.
    expect((await s.owner("POST", `/cards/${cardId}/answer`, { choice: "Yes" })).status).toBe(200)
    const late = await agent("update_card", { card_id: cardId, attachments: [{ data: b64(SAMPLE.png()), content_type: "image/png" }] })
    expect(late.isError).toBe(true)
    expect(s.r2.store.size).toBe(stored)
  })

  it("an agent's reply on a note can carry a screenshot", async () => {
    const s = await twoPeople()
    const item = ((await s.owner("POST", `/feedback/${s.thread.id}/items`, { body: "Header looks off" })).json as { itemId: number }).itemId
    const r = await s.mcp(s.ownerKey)("feedback_reply", {
      item_id: item,
      body: "Fixed, see the screenshot and the animation.",
      attachments: [
        { data: b64(SAMPLE.png()), content_type: "image/png" },
        { data: b64(SAMPLE.gif(320, 200)), content_type: "image/gif" },
      ],
    })
    expect(r.text).toMatch(/Comment added\.\n2 images attached/)
    const t = (await s.owner("GET", `/feedback/${s.thread.id}`)).json as { items: { comments: { attachments: { createdBy: string }[] }[] }[] }
    expect(t.items[0].comments[0].attachments).toEqual([
      expect.objectContaining({ createdBy: "agent", contentType: "image/png" }),
      expect.objectContaining({ createdBy: "agent", contentType: "image/gif", width: 320, height: 200 }),
    ])
  })
})

describe("images: the cost guard (#91)", () => {
  it("checks the edge cache only after the access check, and reads R2 once per miss", async () => {
    const s = await twoPeople()
    const cache = new Map<string, Response>()
    const lookups: string[] = []
    ;(globalThis as { caches?: unknown }).caches = {
      default: {
        match: async (req: Request) => {
          lookups.push(req.url)
          return cache.get(req.url)?.clone()
        },
        put: async (req: Request, res: Response) => {
          cache.set(req.url, res)
        },
      },
    }
    const img = (await s.upload(s.ownerCookie, SAMPLE.png())).json as { id: string }
    await s.owner("POST", `/feedback/${s.thread.id}/items`, { body: "x", attachments: [img.id] })

    expect((await s.view(img.id, { cookie: s.guestCookie })).status).toBe(404)
    expect((await s.view(img.id)).status).toBe(401)
    expect(lookups).toEqual([]) // refused before the cache was even asked

    const first = await s.view(img.id, { cookie: s.ownerCookie })
    const second = await s.view(img.id, { cookie: s.ownerCookie })
    expect([first.status, second.status]).toEqual([200, 200])
    expect([...second.bytes]).toEqual([...SAMPLE.png()])
    expect(s.r2.calls.get).toBe(1)
    expect(lookups).toEqual([`https://attachments.internal/${img.id}`, `https://attachments.internal/${img.id}`])
    // The browser still gets a private copy.
    expect(second.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable")
  })

  it("refuses wrong types and big files before R2, counts a put that failed, and never lists the bucket", async () => {
    const s = await twoPeople()
    const enc = (t: string) => new TextEncoder().encode(t)
    expect((await s.upload(s.ownerCookie, enc("<svg onload=alert(1)>"), "image/svg+xml")).status).toBe(415)
    expect((await s.upload(s.ownerCookie, enc("<html>"), "image/png")).status).toBe(415)
    const big = new Uint8Array(3 * 1024 * 1024 + 1)
    big.set(SAMPLE.png())
    expect((await s.upload(s.ownerCookie, big)).status).toBe(413)
    expect(s.r2.calls.put).toBe(0)
    expect(s.db.prepare(`SELECT COUNT(*) AS n FROM attachment_usage`).get()).toEqual({ n: 0 })

    s.r2.setFailPut(true)
    expect((await s.upload(s.ownerCookie, SAMPLE.png())).status).toBe(502)
    expect(s.db.prepare(`SELECT SUM(uploads) AS n FROM attachment_usage`).get()).toEqual({ n: 1 })
    expect(s.db.prepare(`SELECT COUNT(*) AS n FROM attachments`).get()).toEqual({ n: 0 })
  })

  it("stops a member at 30 uploads a day, with no R2 write for the refused one", async () => {
    const s = await twoPeople()
    for (let i = 0; i < MEMBER_DAILY_UPLOADS; i++) expect((await s.upload(s.guestCookie, SAMPLE.png())).status).toBe(200)
    const refused = await s.upload(s.guestCookie, SAMPLE.png())
    expect(refused.status).toBe(429)
    expect((refused.json as { error: string }).error).toMatch(/daily limit/)
    expect(s.r2.calls.put).toBe(MEMBER_DAILY_UPLOADS)
    // The admin's own allowance is untouched.
    expect((await s.upload(s.ownerCookie, SAMPLE.png())).status).toBe(200)
  })

  it("stops everyone at 20,000 uploads a month and at 5 GB stored, in the app and through MCP", async () => {
    const s = await twoPeople()
    s.db.prepare(`INSERT INTO attachment_usage (person, day, uploads) VALUES ('someone', ?, ?)`).run(usageDay(), MONTHLY_UPLOADS_CAP)
    const month = await s.upload(s.ownerCookie, SAMPLE.png())
    expect(month.status).toBe(429)
    expect((month.json as { error: string }).error).toMatch(/monthly limit/)
    const viaMcp = await s.mcp(s.ownerKey)("ask", { ...ASK, attachments: [{ data: b64(SAMPLE.png()), content_type: "image/png" }] })
    expect(viaMcp.isError).toBe(true)
    expect(viaMcp.text).toMatch(/monthly limit.*Nothing was created/)
    expect(s.db.prepare(`SELECT COUNT(*) AS n FROM cards`).get()).toEqual({ n: 0 })

    s.db.prepare(`DELETE FROM attachment_usage`).run()
    s.db.prepare(`INSERT INTO attachments (id, person, r2_key, content_type, size, created_by, created_at) VALUES ('big', 'me', 'att/big', 'image/webp', ?, 'me', 0)`).run(STORAGE_CAP_BYTES - 10)
    const full = await s.upload(s.ownerCookie, SAMPLE.png())
    expect(full.status).toBe(507)
    expect((full.json as { error: string }).error).toMatch(/storage is full/i)
    expect(s.r2.calls.put).toBe(0)
    // Storage in Settings, for the admin only.
    expect((await s.owner("GET", "/storage")).json).toMatchObject({ storedBytes: STORAGE_CAP_BYTES - 10, capBytes: STORAGE_CAP_BYTES })
    expect((await s.guest("GET", "/storage")).json).toMatchObject({ storedBytes: null, monthUploads: null })
  })

  it("allows at most 10 images on one note, comment, card or answer", async () => {
    const s = await twoPeople()
    const many: string[] = []
    for (let i = 0; i < 11; i++) many.push(((await s.upload(s.ownerCookie, SAMPLE.png())).json as { id: string }).id)
    const r = await s.owner("POST", `/feedback/${s.thread.id}/items`, { body: "lots", attachments: many })
    expect(r.status).toBe(400)
    expect(s.db.prepare(`SELECT COUNT(*) AS n FROM feedback_items`).get()).toEqual({ n: 0 })
    expect((await s.owner("POST", `/feedback/${s.thread.id}/items`, { body: "ten", attachments: many.slice(0, 10) })).status).toBe(200)
    const tooMany = Array.from({ length: 11 }, () => ({ data: b64(SAMPLE.png()), content_type: "image/png" }))
    expect((await s.mcp(s.ownerKey)("ask", { ...ASK, attachments: tooMany })).isError).toBe(true)
  })

  it("has a kill switch: uploads refused and the button hidden, images already sent still load", async () => {
    const s = await twoPeople()
    const img = (await s.upload(s.ownerCookie, SAMPLE.png())).json as { id: string }
    await s.owner("POST", `/feedback/${s.thread.id}/items`, { body: "x", attachments: [img.id] })
    ;(s.env as { ATTACHMENTS_ENABLED?: string }).ATTACHMENTS_ENABLED = "false"
    expect(((await s.owner("GET", "/me")).json as { attachments: boolean }).attachments).toBe(false)
    expect((await s.upload(s.ownerCookie, SAMPLE.png())).status).toBe(503)
    const asked = await s.mcp(s.ownerKey)("ask", { ...ASK, attachments: [{ data: b64(SAMPLE.png()), content_type: "image/png" }] })
    expect(asked.text).toMatch(/turned off.*Nothing was created/)
    expect((await s.view(img.id, { cookie: s.ownerCookie })).status).toBe(200)
    expect(s.r2.calls.put).toBe(1)
  })

  it("cleans up: uploads never sent after a day, and images on notes deleted a month ago (deletes are free)", async () => {
    const s = await twoPeople()
    const pending = (await s.upload(s.ownerCookie, SAMPLE.png())).json as { id: string }
    const kept = (await s.upload(s.ownerCookie, SAMPLE.png())).json as { id: string }
    const item = ((await s.owner("POST", `/feedback/${s.thread.id}/items`, { body: "x", attachments: [kept.id] })).json as { itemId: number }).itemId
    await s.owner("DELETE", `/feedback/items/${item}`)
    const t = Date.now()
    expect(await sweepAttachments(s.env, t)).toBe(0) // too soon for both
    expect(await sweepAttachments(s.env, t + PENDING_KEEP_MS + 1000)).toBe(1)
    expect((await s.view(pending.id, { cookie: s.ownerCookie })).status).toBe(404)
    expect(await sweepAttachments(s.env, t + DELETED_NOTE_KEEP_MS + 1000)).toBe(1)
    expect(s.r2.store.size).toBe(0)
    expect(s.db.prepare(`SELECT COUNT(*) AS n FROM attachments`).get()).toEqual({ n: 0 })
  })
})
