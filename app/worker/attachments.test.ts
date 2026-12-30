import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { SignJWT, exportJWK, generateKeyPair } from "jose"
import { afterEach, describe, expect, it, vi } from "vitest"
import { getAuth } from "./auth"
import { MEMBER_DAILY_UPLOADS, MONTHLY_UPLOADS_CAP, STORAGE_CAP_BYTES, usageDay } from "./attachments-quota"
import { DELETED_NOTE_KEEP_MS, PENDING_KEEP_MS, sweepAttachments } from "./attachments"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"
import { resetKeyCache } from "./oauth-token"
import { LINKS_PER_HOUR, LINK_TTL_MS, sweepUploadLinks } from "./upload-links"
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

  /** Upload raw bytes like an agent does (norte-upload.sh): a bearer token, or none. */
  const agentUpload = (bearer: string | null, bytes: Uint8Array, type = "image/png", extra: Record<string, string> = {}) =>
    call("POST", "/api/attachments", { ...(bearer && { Authorization: `Bearer ${bearer}` }), "Content-Type": type, "Content-Length": String(bytes.length), ...extra }, bytes)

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

  /** An OAuth access token for a connected app, signed like Better Auth's, with the consent holding `scopes`. */
  async function oauthToken(email: string, scopes: string[]) {
    resetKeyCache()
    const kid = `k-${++n}`
    const pair = await generateKeyPair("ES256", { extractable: true })
    const pub = await exportJWK(pair.publicKey)
    const iso = new Date().toISOString()
    db.prepare(`INSERT INTO jwks (id, publicKey, privateKey, createdAt, expiresAt, alg, crv) VALUES (?, ?, 'x', ?, NULL, 'ES256', ?)`).run(kid, JSON.stringify(pub), iso, pub.crv ?? null)
    const user = db.prepare(`SELECT id FROM "user" WHERE email = ?`).get(email) as { id: string }
    const clientId = `client-${kid}`
    db.prepare(`INSERT INTO "oauthClient" (id, clientId, name, redirectUris, createdAt) VALUES (?, ?, 'Claude', '[]', ?)`).run(clientId, clientId, iso)
    db.prepare(`INSERT INTO "oauthConsent" (id, clientId, userId, scopes, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)`).run(`c-${clientId}`, clientId, user.id, JSON.stringify(scopes), iso, iso)
    const t = Math.floor(Date.now() / 1000)
    const token = await new SignJWT({ iss: `${ORIGIN}/api/auth`, aud: `${ORIGIN}/mcp`, azp: clientId, sub: user.id, scope: scopes.join(" "), iat: t, exp: t + 3600 })
      .setProtectedHeader({ alg: "ES256", kid, typ: "JWT" })
      .sign(pair.privateKey)
    return { token, clientId }
  }

  return { db, env, r2, signIn, call, api, upload, agentUpload, view, mcp, oauthToken }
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
  vi.useRealTimers()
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

  it("an agent attaches a screenshot to a card, the user sees it, answers with a photo, and the agent reads that photo", async () => {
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

    // The user answers with a photo only.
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

  it("files an image-only quick note once and keeps its attachment private", async () => {
    const s = await twoPeople()
    const photo = (await s.upload(s.ownerCookie, SAMPLE.png(), "image/png")).json as { id: string }
    const input = { clientId: "quick-photo", attachments: [photo.id] }
    expect((await s.guest("POST", "/feedback/quick", input)).status).toBe(400)
    const saved = await s.owner("POST", "/feedback/quick", input)
    expect(saved.status).toBe(200)
    expect((await s.owner("POST", "/feedback/quick", input)).json).toEqual(saved.json)
    const { itemId } = saved.json as { itemId: number }
    expect(s.db.prepare("SELECT body FROM feedback_items WHERE id = ?").get(itemId)).toEqual({ body: "Photo" })
    expect(s.db.prepare("SELECT target_type, target_id FROM attachments WHERE id = ?").get(photo.id)).toEqual({
      target_type: "feedback_item", target_id: itemId,
    })
    expect((await s.view(photo.id, { cookie: s.guestCookie })).status).toBe(404)
  })

  it("keeps card comment images on their own history entry and hides them after undo", async () => {
    const s = await twoPeople()
    const agent = s.mcp(s.ownerKey)
    const cardId = Number((await agent("ask", ASK)).text.match(/#(\d+)/)![1])
    const photo = (await s.upload(s.ownerCookie, SAMPLE.png(), "image/png")).json as { id: string }
    const path = `/cards/${cardId}/note`
    const input = { clientId: "card-photo", attachments: [photo.id] }
    expect((await s.owner("POST", path, { attachments: ["missing"] })).status).toBe(400)
    const saved = await s.owner("POST", path, input)
    expect(saved.status).toBe(200)
    expect((await s.owner("POST", path, input)).json).toEqual(saved.json)
    const { eventId } = saved.json as { eventId: number }
    const { events } = (await s.owner("GET", `/cards/${cardId}`)).json as { events: { id: number }[] }
    expect(events.find((event) => event.id === eventId)).toMatchObject({
      type: "note", body: "Photo", attachments: [{ id: photo.id, target: "card_comment" }],
    })
    expect((await agent("get_card", { card_id: cardId })).text).toContain(`[on a card comment] id ${photo.id}`)
    expect((await s.view(photo.id, { cookie: s.guestCookie })).status).toBe(404)
    expect((await s.view(photo.id, { cookie: s.ownerCookie })).status).toBe(200)
    await s.owner("POST", "/projects/alpha/members", { email: GUEST })
    expect((await s.view(photo.id, { cookie: s.guestCookie })).status).toBe(200)
    expect((await s.guest("DELETE", `/cards/${cardId}/notes/${eventId}`)).json).toEqual({ ok: false })
    expect((await s.owner("DELETE", `/cards/${cardId}/notes/${eventId}`)).json).toEqual({ ok: true })
    expect((await s.view(photo.id, { cookie: s.ownerCookie })).status).toBe(404)
    await sweepAttachments(s.env)
    expect(s.r2.store.size).toBe(0)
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

describe("images: agents upload over HTTP and attach by id", () => {
  type Uploaded = { id: string; url: string; width: number; height: number; size: number }
  const pending = (s: { db: { prepare(q: string): { get(...a: unknown[]): unknown } } }, id: string) =>
    (s.db.prepare(`SELECT target_type FROM attachments WHERE id = ?`).get(id) as { target_type: string | null } | undefined)?.target_type === null

  it("takes raw bytes with an agent key or an OAuth token that has write or feedback, and refuses everything else", async () => {
    const s = await twoPeople()
    const up = await s.agentUpload(s.ownerKey, SAMPLE.webp(1600, 900), "image/webp")
    expect(up.status).toBe(200)
    const img = up.json as Uploaded
    expect(img).toMatchObject({ url: `${ORIGIN}/api/attachments/${img.id}`, width: 1600, height: 900, size: SAMPLE.webp().length })
    // Pending and the key's person's: they and their agent see it, nobody else.
    expect(s.db.prepare(`SELECT person, target_type, created_by, created_by_name FROM attachments WHERE id = ?`).get(img.id)).toEqual({ person: "me", target_type: null, created_by: "agent", created_by_name: "laptop" })
    expect((await s.view(img.id, { bearer: s.ownerKey })).status).toBe(200)
    expect((await s.view(img.id, { bearer: s.guestKey })).status).toBe(404)

    // OAuth: write or feedback may upload; read only may not.
    for (const scopes of [["write"], ["feedback"], ["read", "write", "feedback"]]) {
      const { token } = await s.oauthToken(OWNER, scopes)
      expect((await s.agentUpload(token, SAMPLE.png())).status).toBe(200)
    }
    const puts = s.r2.calls.put
    const readOnly = await s.oauthToken(OWNER, ["read"])
    const refused = await s.agentUpload(readOnly.token, SAMPLE.png())
    expect(refused.status).toBe(403)
    expect((refused.json as { error: string }).error).toMatch(/"write" or "feedback"/)

    // No auth, a bad token, a revoked key, a revoked connection: nothing is stored or counted.
    expect((await s.agentUpload(null, SAMPLE.png())).status).toBe(401)
    expect((await s.agentUpload("nope", SAMPLE.png())).status).toBe(401)
    const tokens = (await s.guest("GET", "/tokens")).json as { id: number }[]
    expect((await s.agentUpload(s.guestKey, SAMPLE.png())).status).toBe(200)
    await s.guest("DELETE", `/tokens/${tokens[0].id}`)
    expect((await s.agentUpload(s.guestKey, SAMPLE.png())).status).toBe(401)
    const conn = await s.oauthToken(OWNER, ["write"])
    s.db.prepare(`DELETE FROM "oauthConsent" WHERE clientId = ?`).run(conn.clientId)
    expect((await s.agentUpload(conn.token, SAMPLE.png())).status).toBe(401)
    expect(s.r2.calls.put).toBe(puts + 1) // only the guest's upload before the key was revoked
  })

  it("keeps every check on the bearer route: size before the body, type, daily and monthly caps, the kill switch", async () => {
    const s = await twoPeople()
    // A Content-Length over 3 MB is refused before the body is read (here the body is tiny: only the header counts).
    expect((await s.agentUpload(s.ownerKey, SAMPLE.png(), "image/png", { "Content-Length": String(3 * 1024 * 1024 + 1) })).status).toBe(413)
    expect((await s.agentUpload(s.ownerKey, new TextEncoder().encode("<svg/>"), "image/svg+xml")).status).toBe(415)
    expect((await s.agentUpload(s.ownerKey, SAMPLE.png(), "image/jpeg")).status).toBe(415)
    expect(s.r2.calls.put).toBe(0)

    // A member's agent has the member's daily allowance.
    for (let i = 0; i < MEMBER_DAILY_UPLOADS; i++) expect((await s.agentUpload(s.guestKey, SAMPLE.png())).status).toBe(200)
    const daily = await s.agentUpload(s.guestKey, SAMPLE.png())
    expect(daily.status).toBe(429)
    expect((daily.json as { error: string }).error).toMatch(/daily limit/)

    s.db.prepare(`INSERT INTO attachment_usage (person, day, uploads) VALUES ('someone', ?, ?)`).run(usageDay(), MONTHLY_UPLOADS_CAP)
    const { token } = await s.oauthToken(OWNER, ["write"])
    const month = await s.agentUpload(token, SAMPLE.png())
    expect(month.status).toBe(429)
    expect((month.json as { error: string }).error).toMatch(/monthly limit/)
    s.db.prepare(`DELETE FROM attachment_usage WHERE person = 'someone'`).run()

    ;(s.env as { ATTACHMENTS_ENABLED?: string }).ATTACHMENTS_ENABLED = "false"
    expect((await s.agentUpload(s.ownerKey, SAMPLE.png())).status).toBe(503)
    expect(s.r2.calls.put).toBe(MEMBER_DAILY_UPLOADS)
  })

  it("ask, update_card and feedback_reply attach uploads by id, alone or with base64 images", async () => {
    const s = await twoPeople()
    const agent = s.mcp(s.ownerKey)
    const upload = async () => ((await s.agentUpload(s.ownerKey, SAMPLE.webp(1600, 900), "image/webp")).json as Uploaded).id
    const [a, b, c, d] = [await upload(), await upload(), await upload(), await upload()]

    const asked = await agent("ask", { ...ASK, attachment_ids: [a] })
    expect(asked.text).toMatch(/1 image attached/)
    const cardId = Number(asked.text.match(/#(\d+)/)![1])
    const updated = await agent("update_card", { card_id: cardId, attachment_ids: [b], attachments: [{ data: b64(SAMPLE.png()), content_type: "image/png" }] })
    expect(updated.text).toMatch(/2 images attached/)
    const card = (await s.owner("GET", `/cards/${cardId}`)).json as { card: { attachments: { id: string; target: string; createdBy: string }[] } }
    expect(card.card.attachments.map((x) => x.id).slice(0, 2)).toEqual([a, b])
    expect(card.card.attachments).toHaveLength(3)
    expect(card.card.attachments.every((x) => x.target === "card" && x.createdBy === "agent")).toBe(true)

    const item = ((await s.owner("POST", `/feedback/${s.thread.id}/items`, { body: "Header looks off" })).json as { itemId: number }).itemId
    expect((await agent("feedback_reply", { item_id: item, body: "Fixed.", attachment_ids: [c, d] })).text).toMatch(/Comment added\.\n2 images attached/)
    const t = (await s.owner("GET", `/feedback/${s.thread.id}`)).json as { items: { comments: { attachments: { id: string }[] }[] }[] }
    expect(t.items[0].comments[0].attachments.map((x) => x.id)).toEqual([c, d])
    // The phone sees them like any image.
    expect((await s.view(c, { cookie: s.ownerCookie })).status).toBe(200)
  })

  it("refuses another person's upload, one already attached, and more than 10, and changes nothing", async () => {
    const s = await twoPeople()
    const agent = s.mcp(s.ownerKey)
    const upload = async (key = s.ownerKey) => ((await s.agentUpload(key, SAMPLE.png())).json as Uploaded).id
    const theirs = await upload(s.guestKey)
    const used = await upload()
    const cardId = Number((await agent("ask", { ...ASK, attachment_ids: [used] })).text.match(/#(\d+)/)![1])
    const mine = await upload()
    const item = ((await s.owner("POST", `/feedback/${s.thread.id}/items`, { body: "x" })).json as { itemId: number }).itemId
    const counts = () => s.db.prepare(`SELECT (SELECT COUNT(*) FROM cards) AS cards, (SELECT COUNT(*) FROM feedback_comments) AS comments, (SELECT COUNT(*) FROM attachments WHERE target_type IS NOT NULL) AS attached`).get()
    const before = counts()
    const ask0 = (await s.owner("GET", `/cards/${cardId}`)).json as { card: { ask: string } }

    for (const ids of [[theirs], [used], [mine, theirs], [mine, used], [mine, mine], ["00000000-0000-4000-8000-000000000000"]]) {
      const asked = await agent("ask", { ...ASK, ask: "Another question?", attachment_ids: ids })
      expect(asked.isError).toBe(true)
      expect(asked.text).toMatch(/Nothing was created/)
      const upd = await agent("update_card", { card_id: cardId, ask: "Changed title?", attachment_ids: ids })
      expect(upd.isError).toBe(true)
      expect(upd.text).toMatch(/Nothing changed/)
      const reply = await agent("feedback_reply", { item_id: item, body: "see", attachment_ids: ids })
      expect(reply.isError).toBe(true)
      expect(reply.text).toMatch(/Nothing was posted/)
    }
    // The guest's own agent can't attach the owner's upload either.
    expect((await s.mcp(s.guestKey)("feedback_reply", { item_id: item, body: "x", attachment_ids: [mine] })).isError).toBe(true)

    // More than 10: in the list, with base64 added, or with what the card already has.
    const ten: string[] = []
    for (let i = 0; i < 10; i++) ten.push(await upload())
    expect((await agent("ask", { ...ASK, ask: "Eleven?", attachment_ids: [...ten, mine] })).isError).toBe(true)
    expect((await agent("ask", { ...ASK, ask: "Eleven?", attachment_ids: ten, attachments: [{ data: b64(SAMPLE.png()), content_type: "image/png" }] })).isError).toBe(true)
    const full = await agent("update_card", { card_id: cardId, attachment_ids: ten })
    expect(full.isError).toBe(true)
    expect(full.text).toMatch(/has 1 images; at most 10/)

    expect(counts()).toEqual(before)
    expect(((await s.owner("GET", `/cards/${cardId}`)).json as { card: { ask: string } }).card.ask).toBe(ask0.card.ask)
    for (const id of [theirs, mine, ...ten]) expect(pending(s, id)).toBe(true)
    // Still usable once the request is right.
    expect((await agent("update_card", { card_id: cardId, attachment_ids: ten.slice(0, 9) })).text).toMatch(/9 images attached/)
  })
})

describe("images: one-time upload links, for agents that signed in (#262)", () => {
  type S = Awaited<ReturnType<typeof twoPeople>>
  const tokensIn = (text: string) => [...text.matchAll(/#(nup_[A-Za-z0-9_-]{43})'/g)].map((m) => m[1])
  const link = async (s: S, bearer: string) => {
    const r = await s.mcp(bearer)("upload_link")
    expect(r.isError, r.text).toBe(false)
    return tokensIn(r.text)[0]
  }
  const uploads = (s: S) => s.db.prepare(`SELECT COUNT(*) AS n FROM attachments`).get() as { n: number }
  const links = (s: S) => (s.db.prepare(`SELECT COUNT(*) AS n FROM upload_links`).get() as { n: number }).n

  it("an app signed in with OAuth attaches a screenshot to a card, and the user sees it", async () => {
    const s = await twoPeople()
    const { token, clientId } = await s.oauthToken(OWNER, ["read", "write"])
    const app = s.mcp(token)
    const r = await app("upload_link")
    const [nup] = tokensIn(r.text)
    expect(r.text).toContain(`scripts/norte-upload.sh shot.png --link '${ORIGIN}/api/attachments#${nup}'`)
    const up = await s.agentUpload(nup, SAMPLE.webp(1600, 900), "application/octet-stream") // as the curl line sends it
    expect(up.status).toBe(200)
    const id = (up.json as { id: string }).id
    expect(s.db.prepare(`SELECT person, target_type, content_type, created_by, created_by_name FROM attachments WHERE id = ?`).get(id)).toEqual({ person: "me", target_type: null, content_type: "image/webp", created_by: "agent", created_by_name: "Claude" })
    expect(s.db.prepare(`SELECT person, client_id, key_id FROM upload_links`).all()).toEqual([{ person: "me", client_id: clientId, key_id: null }])
    const asked = await app("ask", { ...ASK, attachment_ids: [id] })
    expect(asked.text).toMatch(/1 image attached/)
    const seen = await s.view(id, { cookie: s.ownerCookie })
    expect([...seen.bytes]).toEqual([...SAMPLE.webp(1600, 900)])
  })

  it("works once: not again, not twice at the same time, not after a refused upload", async () => {
    const s = await twoPeople()
    const { token } = await s.oauthToken(OWNER, ["write"])
    const first = await link(s, token)
    expect((await s.agentUpload(first, SAMPLE.png())).status).toBe(200)
    const again = await s.agentUpload(first, SAMPLE.png())
    expect(again.status).toBe(401)
    expect((again.json as { error: string }).error).toMatch(/already used.*upload_link/)

    const raced = await link(s, token)
    const both = await Promise.all([s.agentUpload(raced, SAMPLE.png()), s.agentUpload(raced, SAMPLE.png())])
    expect(both.map((r) => r.status).sort()).toEqual([200, 401])

    const wrong = await link(s, token)
    expect((await s.agentUpload(wrong, new TextEncoder().encode("<svg/>"), "image/svg+xml")).status).toBe(415)
    expect((await s.agentUpload(wrong, SAMPLE.png())).status).toBe(401)
    expect(s.r2.calls.put).toBe(2)
    expect(uploads(s)).toEqual({ n: 2 })
  })

  it("expires after 10 minutes, and the scheduler removes the row", async () => {
    const s = await twoPeople()
    const { token } = await s.oauthToken(OWNER, ["write"])
    const [late, inTime] = [await link(s, token), await link(s, token)]
    const t = Date.now()
    vi.useFakeTimers({ now: t + LINK_TTL_MS - 5000, toFake: ["Date"] })
    expect((await s.agentUpload(inTime, SAMPLE.png())).status).toBe(200)
    vi.setSystemTime(t + LINK_TTL_MS + 1)
    expect((await s.agentUpload(late, SAMPLE.png())).status).toBe(401)
    expect(s.r2.calls.put).toBe(1)
    expect(await sweepUploadLinks(s.env)).toBe(0) // still counts for the hourly limit
    expect(await sweepUploadLinks(s.env, t + 3600_000 + 1000)).toBe(2)
  })

  it("only uploads: it can't read an image, call a tool or reach the app's API", async () => {
    const s = await twoPeople()
    const { token } = await s.oauthToken(OWNER, ["read", "write", "feedback"])
    const img = (await s.agentUpload(token, SAMPLE.png())).json as { id: string }
    const nup = await link(s, token)
    expect((await s.view(img.id, { bearer: nup })).status).toBe(401)
    expect((await s.call("GET", "/api/cards", { Authorization: `Bearer ${nup}` })).status).toBe(401)
    expect((await s.call("POST", "/mcp", { Authorization: `Bearer ${nup}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }))).status).toBe(401)
    // In the address it does nothing, and none of that used it up.
    expect((await s.call("POST", `/api/attachments?token=${nup}`, { "Content-Type": "image/png", "Content-Length": "33" }, SAMPLE.png())).status).toBe(401)
    expect((await s.agentUpload(nup, SAMPLE.png())).status).toBe(200)
    for (const bad of ["nup_", `nup_${"A".repeat(43)}`, `${nup}x`]) expect((await s.agentUpload(bad, SAMPLE.png())).status).toBe(401)
  })

  it("belongs to the person who asked: whoever sends the file, only their agents can see or attach it", async () => {
    const s = await twoPeople()
    const guest = await s.oauthToken(GUEST, ["read", "write"])
    const owner = await s.oauthToken(OWNER, ["read", "write"])
    const id = ((await s.agentUpload(await link(s, guest.token), SAMPLE.png())).json as { id: string }).id
    expect((await s.view(id, { bearer: owner.token })).status).toBe(404)
    expect((await s.view(id, { cookie: s.ownerCookie })).status).toBe(404)
    expect((await s.mcp(owner.token)("ask", { ...ASK, attachment_ids: [id] })).isError).toBe(true)
    // And it counts on their allowance, not the owner's.
    expect(s.db.prepare(`SELECT person, uploads FROM attachment_usage`).all()).toEqual([{ person: expect.not.stringMatching(/^me$/), uploads: 1 }])
    // The guest has no access to the owner's project, so their image can't get onto its cards.
    const cardId = Number((await s.mcp(s.ownerKey)("ask", ASK)).text.match(/#(\d+)/)![1])
    expect((await s.mcp(guest.token)("update_card", { card_id: cardId, attachment_ids: [id] })).text).toMatch(/not found/)
  })

  it("needs write or feedback, when asked for and when used", async () => {
    const s = await twoPeople()
    const readOnly = await s.oauthToken(OWNER, ["read"])
    const no = await s.mcp(readOnly.token)("upload_link")
    expect(no.isError).toBe(true)
    expect(no.text).toMatch(/"write" or "feedback" scope/)
    expect(links(s)).toBe(0)
    for (const scope of ["write", "feedback"]) {
      const { token } = await s.oauthToken(OWNER, [scope])
      expect((await s.agentUpload(await link(s, token), SAMPLE.png())).status).toBe(200)
    }
    // Connected again with fewer scopes between the two steps: the link shrinks with it.
    const { token, clientId } = await s.oauthToken(OWNER, ["read", "write"])
    const nup = await link(s, token)
    s.db.prepare(`UPDATE "oauthConsent" SET scopes = '["read"]' WHERE clientId = ?`).run(clientId)
    expect((await s.agentUpload(nup, SAMPLE.png())).status).toBe(403)
    expect(s.r2.calls.put).toBe(2)
  })

  it("dies with its app, key or person, and nobody else's", async () => {
    const s = await twoPeople()
    const a = await s.oauthToken(OWNER, ["write"])
    const other = await s.oauthToken(OWNER, ["write"])
    const [linkA, linkOther] = [await link(s, a.token), await link(s, other.token)]
    const consent = s.db.prepare(`SELECT * FROM "oauthConsent" WHERE clientId = ?`).get(a.clientId) as Record<string, string>
    expect((await s.owner("DELETE", `/connections/${a.clientId}`)).json).toEqual({ ok: true })
    expect((await s.agentUpload(linkA, SAMPLE.png())).status).toBe(401)
    // Connecting the same app again doesn't bring the old link back.
    s.db.prepare(`INSERT INTO "oauthConsent" (id, clientId, userId, scopes, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)`).run(consent.id, consent.clientId, consent.userId, consent.scopes, consent.createdAt, consent.updatedAt)
    expect((await s.agentUpload(linkA, SAMPLE.png())).status).toBe(401)
    expect((await s.agentUpload(linkOther, SAMPLE.png())).status).toBe(200)

    // Without the clean-up on revoke, the check when it's used still refuses.
    const orphan = await link(s, other.token)
    s.db.prepare(`DELETE FROM "oauthConsent" WHERE clientId = ?`).run(other.clientId)
    expect((await s.agentUpload(orphan, SAMPLE.png())).status).toBe(401)

    const byKey = await link(s, s.ownerKey)
    const keyId = ((await s.owner("GET", "/tokens")).json as { id: number }[])[0].id
    await s.owner("DELETE", `/tokens/${keyId}`)
    expect((await s.agentUpload(byKey, SAMPLE.png())).status).toBe(401)

    const guest = await s.oauthToken(GUEST, ["write"])
    const [viaApp, viaKey] = [await link(s, guest.token), await link(s, s.guestKey)]
    const uid = (s.db.prepare(`SELECT id FROM "user" WHERE email = ?`).get(GUEST) as { id: string }).id
    expect((await s.owner("DELETE", `/admin/people/${uid}`)).status).toBe(200)
    for (const l of [viaApp, viaKey]) expect((await s.agentUpload(l, SAMPLE.png())).status).toBe(401)
    expect(s.db.prepare(`SELECT COUNT(*) AS n FROM upload_links WHERE person = ?`).get(uid)).toEqual({ n: 0 })
    expect(s.r2.calls.put).toBe(1)
  })

  it("keeps every check: size, type, the daily, monthly and storage caps, the kill switch", async () => {
    const s = await twoPeople()
    const { token } = await s.oauthToken(GUEST, ["write"])
    const get = () => link(s, token)
    const refusedNow = async (why: RegExp) => {
      const before = links(s)
      const r = await s.mcp(token)("upload_link")
      expect(r.isError).toBe(true)
      expect(r.text).toMatch(why)
      expect(links(s)).toBe(before)
    }
    expect((await s.agentUpload(await get(), SAMPLE.png(), "image/png", { "Content-Length": String(3 * 1024 * 1024 + 1) })).status).toBe(413)
    const big = new Uint8Array(3 * 1024 * 1024 + 1)
    big.set(SAMPLE.png())
    expect((await s.agentUpload(await get(), big, "image/png", { "Content-Length": "33" })).status).toBe(413) // a length that lies
    expect((await s.call("POST", "/api/attachments", { Authorization: `Bearer ${await get()}`, "Content-Type": "image/png" }, SAMPLE.png())).status).toBe(411)
    expect((await s.agentUpload(await get(), new TextEncoder().encode("<svg/>"), "application/octet-stream")).status).toBe(415)
    expect((await s.agentUpload(await get(), SAMPLE.png(), "image/jpeg")).status).toBe(415)

    // Each cap, reached after the link was given out: refused at the upload, and then no more links.
    const usage = (person: string, n: number) => s.db.prepare(`INSERT INTO attachment_usage (person, day, uploads) VALUES (?, ?, ?)`).run(person, usageDay(), n)
    const uid = (s.db.prepare(`SELECT id FROM "user" WHERE email = ?`).get(GUEST) as { id: string }).id
    let nup = await get()
    usage(uid, MEMBER_DAILY_UPLOADS)
    expect((await s.agentUpload(nup, SAMPLE.png())).status).toBe(429)
    await refusedNow(/daily limit/)
    s.db.prepare(`DELETE FROM attachment_usage`).run()

    nup = await get()
    usage("someone", MONTHLY_UPLOADS_CAP)
    expect((await s.agentUpload(nup, SAMPLE.png())).status).toBe(429)
    await refusedNow(/monthly limit/)
    s.db.prepare(`DELETE FROM attachment_usage`).run()

    nup = await get()
    s.db.prepare(`INSERT INTO attachments (id, person, r2_key, content_type, size, created_by, created_at) VALUES ('big', 'me', 'att/big', 'image/webp', ?, 'me', 0)`).run(STORAGE_CAP_BYTES - 10)
    expect((await s.agentUpload(nup, SAMPLE.png())).status).toBe(507)
    await s.mcp(token)("upload_link") // 10 bytes free: a link may still be given, the upload decides
    s.db.prepare(`UPDATE attachments SET size = ?`).run(STORAGE_CAP_BYTES)
    await refusedNow(/storage is full/i)
    s.db.prepare(`DELETE FROM attachments`).run()

    nup = await get()
    ;(s.env as { ATTACHMENTS_ENABLED?: string }).ATTACHMENTS_ENABLED = "false"
    expect((await s.agentUpload(nup, SAMPLE.png())).status).toBe(503)
    await refusedNow(/turned off/)
    expect(s.r2.calls.put).toBe(0)
  })

  it("limits how many links a person's agents can ask for in an hour, all apps together", async () => {
    const s = await twoPeople()
    const { token } = await s.oauthToken(OWNER, ["write"])
    const ten = await s.mcp(token)("upload_link", { count: 10 })
    expect(new Set(tokensIn(ten.text)).size).toBe(10)
    expect(ten.text).toContain("scripts/norte-upload.sh shot1.png shot2.png")
    expect((await s.mcp(token)("upload_link", { count: 11 })).isError).toBe(true)
    for (let i = 0; i < LINKS_PER_HOUR / 10 - 2; i++) await s.mcp(s.ownerKey)("upload_link", { count: 10 })
    // Nine left after one more: ten don't fit, at once or together.
    await link(s, token)
    const raced = await Promise.all([s.mcp(token)("upload_link", { count: 9 }), s.mcp(s.ownerKey)("upload_link", { count: 9 })])
    expect(raced.map((r) => r.isError).sort()).toEqual([false, true])
    const over = await s.mcp(token)("upload_link")
    expect(over.text).toMatch(/60 upload links in an hour.*No link was made/)
    expect(links(s)).toBe(LINKS_PER_HOUR)
    // Someone else's limit is their own. An hour later there's room again.
    await link(s, s.guestKey)
    vi.useFakeTimers({ now: Date.now() + 3600_000 + 1000, toFake: ["Date"] })
    expect((await s.mcp(s.ownerKey)("upload_link")).isError).toBe(false)
  })

  it("never writes the token to a log, the address or the database", async () => {
    const logged: unknown[] = []
    const s = await twoPeople()
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a) => void logged.push(...a)))
    const { token } = await s.oauthToken(OWNER, ["write"])
    const nup = await link(s, token)
    s.r2.setFailPut(true)
    expect((await s.agentUpload(nup, SAMPLE.png())).status).toBe(502) // the one path that logs
    s.r2.setFailPut(false)
    const used = await link(s, token)
    const id = ((await s.agentUpload(used, SAMPLE.png())).json as { id: string }).id
    await s.mcp(token)("ask", { ...ASK, attachment_ids: [id] })
    spies.forEach((x) => x.mockRestore())
    const tables = (s.db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]).map((t) => t.name)
    const dump = JSON.stringify(tables.map((t) => s.db.prepare(`SELECT * FROM "${t}"`).all())) + logged.map(String).join("\n")
    expect(logged.length).toBeGreaterThan(0)
    expect(dump).toContain(id)
    for (const secret of [nup, used]) expect(dump).not.toContain(secret.slice(4))
  })
})
