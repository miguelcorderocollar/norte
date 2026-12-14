import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { getAuth } from "./auth"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"
import worker from "./index"

// Users, invites and shared projects (#88), end to end: two real people signed in by magic link,
// the app's API and the MCP server, against one database.

const ORIGIN = "http://localhost:5173"
const OWNER = "owner@example.com"
const GUEST = "guest@example.com"
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext
let n = 0

function setup() {
  const { db, DB } = fakeD1()
  db.exec(`CREATE TABLE _norte_migrations (name TEXT PRIMARY KEY, at INTEGER NOT NULL)`)
  for (const f of readdirSync("migrations").sort()) {
    db.exec(readFileSync(join("migrations", f), "utf8"))
    db.prepare(`INSERT INTO _norte_migrations (name, at) VALUES (?, 0)`).run(f)
  }
  const env = {
    DB,
    BETTER_AUTH_SECRET: `users-test-${++n}-${"x".repeat(32)}`,
    // Only the owner is on the bootstrap list: the guest gets in by invite.
    ALLOWED_EMAILS: OWNER,
    ALLOWED_GITHUB: "someone",
    EMAIL_FROM: "Norte <norte@example.com>",
    DEV_MODE: "false",
  } as unknown as Env

  /** Ask for a magic link like the phone does. Returns the session cookie, or null when no link was sent. */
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

  /** The app's API as one signed-in person. */
  const api = (cookie: string) => async (method: string, path: string, body?: unknown) => {
    const res = await worker.fetch(
      new Request(`${ORIGIN}/api${path}`, { method, headers: { Cookie: cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }),
      env,
      ctx,
    )
    const text = await res.text()
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      json = text
    }
    return { status: res.status, json: json as never }
  }

  /** One MCP tool call with an agent key. Returns the HTTP status and the tool's text. */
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
    if (res.status !== 200) return { status: res.status, text: "" }
    const body = (await res.json()) as { result?: { content?: { text: string }[] } }
    return { status: 200, text: body.result?.content?.map((c) => c.text).join("\n") ?? "" }
  }

  return { db, env, signIn, api, mcp }
}

const ASK = {
  project: "alpha",
  type: "question",
  ask: "Ship the alpha this week?",
  why: "It's ready.",
  choices: ["Ship it", "Wait"],
  default_action: "Wait a week",
  kind: "direction",
  effort: "tap",
}

describe("two people, one Norte (#88)", () => {
  it("a member can't see or act on a project that isn't shared with them, through the API or MCP; sharing opens it, unsharing closes it", async () => {
    const { db, signIn, api, mcp } = setup()

    // The owner signs in (the first user: the admin, owner of everything from before) and makes an agent key.
    const ownerCookie = (await signIn(OWNER))!
    expect(ownerCookie).toBeTruthy()
    const owner = api(ownerCookie)
    expect(((await owner("GET", "/me")).json as { isAdmin: boolean }).isAdmin).toBe(true)
    const ownerKey = ((await owner("POST", "/tokens", { name: "laptop" })).json as { token: string }).token
    const ownerAgent = mcp(ownerKey)

    // The owner's agent asks in a new project; the owner adds a notes thread with a note.
    const asked = await ownerAgent("ask", ASK)
    expect(asked.text).toMatch(/#\d+/)
    const cardId = Number(asked.text.match(/#(\d+)/)![1])
    const thread = ((await owner("POST", "/feedback", { title: "Alpha notes", project: "alpha" })).json as { thread: { id: number } }).thread
    const withItem = (await owner("POST", `/feedback/${thread.id}/items`, { body: "The login button is secret-word blue" })).json as { itemId: number }
    const itemId = withItem.itemId
    expect((await owner("GET", "/cards?status=waiting")).json).toHaveLength(1)

    // The guest isn't on the allow-list: no link is sent.
    expect(await signIn(GUEST)).toBeNull()

    // The admin invites them by email; now they can sign in.
    const invited = await owner("POST", "/admin/invites", { email: GUEST })
    expect(invited.status).toBe(200)
    expect(invited.json).toMatchObject({ created: true, emailed: true })
    const guestCookie = (await signIn(GUEST))!
    expect(guestCookie).toBeTruthy()
    const guest = api(guestCookie)
    expect(((await guest("GET", "/me")).json as { isAdmin: boolean }).isAdmin).toBe(false)
    expect((await guest("GET", "/admin/people")).status).toBe(403)
    expect((await guest("POST", "/admin/invites", { email: "friend@example.com" })).status).toBe(403)
    expect((db.prepare(`SELECT accepted_at FROM invites WHERE email = ?`).get(GUEST) as { accepted_at: number | null }).accepted_at).toBeTruthy()

    // ---- not shared: the API shows nothing and refuses every action ----
    const hidden = async () => {
      expect(((await guest("GET", "/projects")).json as { id: string }[]).map((p) => p.id)).not.toContain("alpha")
      expect((await guest("GET", "/projects/alpha")).status).toBe(404)
      expect((await guest("GET", "/projects/alpha/members")).status).toBe(404)
      expect((await guest("PATCH", "/projects/alpha", { muted: true })).status).toBe(404)
      expect(((await guest("GET", "/cards?status=waiting")).json as { projectId: string }[]).filter((c) => c.projectId === "alpha")).toEqual([])
      expect((await guest("GET", `/cards/${cardId}`)).status).toBe(404)
      expect((await guest("POST", `/cards/${cardId}/answer`, { choice: "Ship it" })).status).toBe(404)
      expect((await guest("POST", `/cards/${cardId}/decline`, {})).status).toBe(404)
      expect((await guest("POST", `/cards/${cardId}/defer`, { until: Date.now() + 1e6 })).status).toBe(404)
      expect((await guest("POST", `/cards/${cardId}/priority`, { priority: "high" })).status).toBe(404)
      expect(((await guest("GET", "/home")).json as { projects: { id: string }[] }).projects.map((p) => p.id)).not.toContain("alpha")
      const found = (await guest("GET", "/search?q=secret")).json as { cards: unknown[]; feedback: unknown[]; projects: unknown[] }
      expect([found.cards, found.feedback, found.projects]).toEqual([[], [], []])
      expect(((await guest("GET", "/search?q=alpha")).json as { cards: unknown[] }).cards).toEqual([])
      expect(((await guest("GET", "/changes?after=0")).json as { events: { projectId: string | null }[] }).events.filter((e) => e.projectId === "alpha")).toEqual([])
      expect(((await guest("GET", "/feedback")).json as { projectId: string | null }[]).filter((t) => t.projectId === "alpha")).toEqual([])
      expect((await guest("GET", `/feedback/${thread.id}`)).status).toBe(404)
      expect((await guest("POST", `/feedback/${thread.id}/items`, { body: "sneaky" })).status).toBe(404)
      expect((await guest("POST", `/feedback/${thread.id}/seen`)).status).toBe(404)
      expect((await guest("POST", `/feedback/items/${itemId}/comments`, { body: "sneaky" })).status).toBe(404)
      expect((await guest("PATCH", `/feedback/items/${itemId}`, { status: "wont_do" })).status).toBe(404)
      expect(((await guest("DELETE", `/feedback/items/${itemId}`)).json as { ok: boolean }).ok).toBe(false)
      expect((await guest("POST", `/feedback/items/${itemId}/move`, { projectId: "alpha" })).status).toBe(404)
      expect((await guest("GET", `/feedback/items/${itemId}/placement`)).status).toBe(404)
    }
    await hidden()

    // ---- and their agent's key sees nothing either ----
    const guestKey = ((await guest("POST", "/tokens", { name: "guest laptop" })).json as { token: string }).token
    const guestAgent = mcp(guestKey)
    const agentHidden = async () => {
      expect((await guestAgent("get_card", { card_id: cardId })).text).toMatch(/not found/i)
      expect((await guestAgent("list_cards", {})).text).not.toContain("Ship the alpha")
      expect((await guestAgent("check", {})).text).not.toContain("Ship the alpha")
      expect((await guestAgent("search", { query: "secret" })).text).not.toContain("login button")
      expect((await guestAgent("projects", {})).text).not.toContain("alpha")
      expect((await guestAgent("feedback_read", { thread_id: thread.id })).text).toMatch(/not found/i)
      expect((await guestAgent("feedback_reply", { item_id: itemId, body: "sneaky" })).text).toMatch(/not found/i)
      expect((await guestAgent("ack", { card_id: cardId, what_i_did: "Shipped it" })).text).toMatch(/not found/i)
      expect((await guestAgent("withdraw", { card_id: cardId, reason: "Not needed" })).text).toMatch(/not found/i)
      expect((await guestAgent("link", { card_id: cardId, url: "https://example.com/pr/1" })).text).toMatch(/not found/i)
      // Asking in someone else's project is refused, and nothing is written.
      expect((await guestAgent("ask", { ...ASK, ask: "Can I join alpha?" })).text).toMatch(/belongs to someone else/)
    }
    await agentHidden()
    expect(db.prepare(`SELECT status FROM cards WHERE id = ?`).get(cardId)).toEqual({ status: "waiting" })
    expect(db.prepare(`SELECT COUNT(*) AS n FROM cards`).get()).toEqual({ n: 1 })
    expect(db.prepare(`SELECT COUNT(*) AS n FROM feedback_comments`).get()).toEqual({ n: 0 })
    expect(db.prepare(`SELECT status FROM feedback_items WHERE id = ?`).get(itemId)).toEqual({ status: "new" })

    // The guest's own project is theirs alone.
    expect((await guestAgent("ask", { ...ASK, project: "beta", ask: "Beta question?" })).text).toMatch(/#\d+/)
    expect(((await owner("GET", "/projects")).json as { id: string }[]).map((p) => p.id)).toEqual(["alpha"])

    // ---- the owner shares alpha: the guest sees it, answers, adds a note; settings stay the owner's ----
    expect((await guest("POST", "/projects/alpha/members", { email: GUEST })).status).toBe(404)
    expect((await owner("POST", "/projects/alpha/members", { email: "nobody@example.com" })).status).toBe(404)
    const shared = await owner("POST", "/projects/alpha/members", { email: GUEST })
    expect(shared.status).toBe(200)
    const members = shared.json as { person: string; role: string; email: string }[]
    expect(members.map((m) => [m.email, m.role])).toEqual([
      [OWNER, "owner"],
      [GUEST, "member"],
    ])
    const guestPerson = members[1].person

    const project = (await guest("GET", "/projects/alpha")).json as { role: string; ownerName: string }
    expect(project.role).toBe("member")
    expect((await guest("PATCH", "/projects/alpha", { muted: true })).status).toBe(403)
    expect((await guest("GET", `/cards/${cardId}`)).status).toBe(200)
    expect((await guest("GET", `/feedback/${thread.id}`)).status).toBe(200)
    expect(((await guest("GET", "/search?q=secret")).json as { feedback: unknown[] }).feedback).toHaveLength(1)
    expect(((await guest("GET", "/changes?after=0")).json as { events: unknown[] }).events.length).toBeGreaterThan(0)
    expect((await guestAgent("get_card", { card_id: cardId })).text).toContain("Ship the alpha")
    const answered = await guest("POST", `/cards/${cardId}/answer`, { choice: "Ship it" })
    expect(answered.status).toBe(200)
    expect((await guest("POST", `/feedback/items/${itemId}/comments`, { body: "Agreed" })).status).toBe(200)
    // The owner's agent picks the member's answer up.
    expect((await ownerAgent("check", { project: "alpha" })).text).toContain("Ship it")

    // ---- unshared: closed again ----
    expect((await owner("DELETE", `/projects/alpha/members/${encodeURIComponent(guestPerson)}`)).status).toBe(200)
    await hidden()
    await agentHidden()

    // ---- removed: sessions, keys and the invite go; they can't sign in again ----
    const people = (await owner("GET", "/admin/people")).json as { people: { userId: string; email: string; you: boolean }[] }
    const target = people.people.find((p) => p.email === GUEST)!
    const self = people.people.find((p) => p.email === OWNER)!
    expect((await owner("DELETE", `/admin/people/${self.userId}`)).status).toBe(400)
    expect((await owner("DELETE", `/admin/people/${target.userId}`)).status).toBe(200)
    expect((await guest("GET", "/me")).status).toBe(401)
    expect((await guestAgent("projects", {})).status).toBe(401)
    expect(await signIn(GUEST)).toBeNull()
    // Their project stays in the database, unseen by anyone: nothing is deleted.
    expect(db.prepare(`SELECT COUNT(*) AS n FROM projects WHERE id = 'beta'`).get()).toEqual({ n: 1 })
    // The owner is untouched.
    expect((await owner("GET", "/cards?status=answered")).json).toHaveLength(1)
    expect((await ownerAgent("projects", {})).status).toBe(200)
  })

  it("a member's limits: no call model or minutes above the default, connections and devices are their own", async () => {
    const { signIn, api, env } = setup()
    const owner = api((await signIn(OWNER))!)
    await owner("POST", "/admin/invites", { email: GUEST })
    const guest = api((await signIn(GUEST))!)
    expect((await guest("PATCH", "/settings", { voiceDailyMinutes: 120 })).status).toBe(403)
    expect((await guest("PATCH", "/settings", { voiceDailyMinutes: 10 })).status).toBe(200)
    expect((await owner("PATCH", "/settings", { voiceDailyMinutes: 120 })).status).toBe(200)
    // Settings are per person.
    expect(((await guest("GET", "/settings")).json as { voiceDailyMinutes: number }).voiceDailyMinutes).toBe(10)
    expect(((await owner("GET", "/settings")).json as { voiceDailyMinutes: number }).voiceDailyMinutes).toBe(120)

    // Each person's connected apps are their own: the guest can't see or revoke the owner's.
    const ownerId = (env.DB as unknown as { prepare: (s: string) => { bind: (...a: unknown[]) => { first: () => Promise<{ id: string }> } } })
    const { id: uid } = await ownerId.prepare(`SELECT id FROM "user" WHERE email = ?`).bind(OWNER).first()
    await env.DB.prepare(`INSERT INTO "oauthClient" (id, clientId, name, redirectUris, createdAt) VALUES ('c', 'c', 'Claude', '[]', '2026-12-01')`).run()
    await env.DB.prepare(`INSERT INTO "oauthConsent" (id, clientId, userId, scopes, createdAt, updatedAt) VALUES ('k', 'c', ?, 'read', '2026-12-01', '2026-12-01')`).bind(uid).run()
    expect((await owner("GET", "/connections")).json).toHaveLength(1)
    expect((await guest("GET", "/connections")).json).toEqual([])
    expect(((await guest("DELETE", "/connections/c")).json as { ok: boolean }).ok).toBe(false)
    expect((await owner("GET", "/connections")).json).toHaveLength(1)
  })

  it("invites: an email or a GitHub login, once each, and the admin can take one back", async () => {
    const { signIn, api } = setup()
    const owner = api((await signIn(OWNER))!)
    expect((await owner("POST", "/admin/invites", { email: "not an email" })).status).toBe(400)
    expect((await owner("POST", "/admin/invites", {})).status).toBe(400)
    expect((await owner("POST", "/admin/invites", { github: "@Some-Login" })).json).toMatchObject({ created: true, emailed: false })
    expect((await owner("POST", "/admin/invites", { email: "Friend@Example.com" })).json).toMatchObject({ created: true })
    expect((await owner("POST", "/admin/invites", { email: "friend@example.com" })).json).toMatchObject({ created: false })
    const list = (await owner("GET", "/admin/people")).json as { invites: { id: number; email: string | null; github: string | null }[] }
    expect(list.invites.map((i) => i.email ?? i.github).sort()).toEqual(["friend@example.com", "some-login"])
    const friend = list.invites.find((i) => i.email)!
    expect((await owner("DELETE", `/admin/invites/${friend.id}`)).status).toBe(200)
    expect(await signIn("friend@example.com")).toBeNull()
  })
})
