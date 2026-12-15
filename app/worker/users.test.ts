import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { getAuth } from "./auth"
import { MEMBER_AI_DAILY } from "./ai-usage"
import { githubInvited } from "./people"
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

  it("shared work: links, reopen, snooze and note moves stay inside what a member can see; a member's answer is theirs, not the user's", async () => {
    const { db, signIn, api, mcp } = setup()
    const owner = api((await signIn(OWNER))!)
    const ownerAgent = mcp(((await owner("POST", "/tokens", { name: "laptop" })).json as { token: string }).token)
    const cardId = Number((await ownerAgent("ask", ASK)).text.match(/#(\d+)/)![1])
    const thread = ((await owner("POST", "/feedback", { title: "Alpha notes", project: "alpha" })).json as { thread: { id: number } }).thread
    const thread2 = ((await owner("POST", "/feedback", { title: "Alpha more", project: "alpha" })).json as { thread: { id: number } }).thread
    const itemId = ((await owner("POST", `/feedback/${thread.id}/items`, { body: "Owner's note" })).json as { itemId: number }).itemId
    expect((await owner("POST", "/relations", { a: { type: "card", id: cardId }, b: { type: "feedback", id: itemId } })).status).toBe(200)
    const relId = (db.prepare(`SELECT id FROM relations`).get() as { id: number }).id

    await owner("POST", "/admin/invites", { email: GUEST })
    const guest = api((await signIn(GUEST))!)
    const guestAgent = mcp(((await guest("POST", "/tokens", { name: "guest laptop" })).json as { token: string }).token)
    const guestCard = Number((await guestAgent("ask", { ...ASK, project: "beta", ask: "Beta question?" })).text.match(/#(\d+)/)![1])

    // ---- not shared: no linking, unlinking, reopening, snoozing or retagging ----
    expect((await guest("POST", "/relations", { a: { type: "card", id: guestCard }, b: { type: "card", id: cardId } })).status).toBe(400)
    expect((await guest("POST", "/relations", { a: { type: "card", id: guestCard }, b: { type: "feedback", id: itemId } })).status).toBe(400)
    expect(((await guest("DELETE", `/relations/${relId}`)).json as { ok: boolean }).ok).toBe(false)
    expect((await guestAgent("reopen", { card_id: cardId, reason: "Look again" })).text).toMatch(/not found/i)
    expect((await guestAgent("update_card", { card_id: cardId, snooze_until: "tomorrow" })).text).toMatch(/not found/i)
    expect((await guestAgent("feedback_update", { item_id: itemId, tag: "bug" })).text).toMatch(/not found/i)
    expect((await guestAgent("feedback_update", { item_id: itemId, project: "beta" })).text).toMatch(/not found/i)
    expect(db.prepare(`SELECT COUNT(*) AS n FROM relations`).get()).toEqual({ n: 1 })
    expect(db.prepare(`SELECT deferred_until, status FROM cards WHERE id = ?`).get(cardId)).toEqual({ deferred_until: null, status: "waiting" })
    expect(db.prepare(`SELECT tag_source, thread_id FROM feedback_items WHERE id = ?`).get(itemId)).toMatchObject({ thread_id: thread.id })
    expect((db.prepare(`SELECT tag_source FROM feedback_items WHERE id = ?`).get(itemId) as { tag_source: string | null }).tag_source).not.toBe("manual")

    // ---- shared: the member answers, and agents see who did ----
    await owner("POST", "/projects/alpha/members", { email: GUEST })
    expect((await guest("POST", `/cards/${cardId}/answer`, { choice: "Ship it" })).status).toBe(200)
    expect((await ownerAgent("get_card", { card_id: cardId })).text).toContain(`Answered by ${GUEST}`)
    expect((await ownerAgent("get_card", { card_id: cardId })).text).not.toContain("The user's answer")
    expect((await ownerAgent("check", { project: "alpha", compact: true })).text).toContain(`(by ${GUEST})`)
    expect((await ownerAgent("check", { project: "alpha", since: 0 })).text).toMatch(new RegExp(`card #${cardId} \\[alpha\\] answered by ${GUEST}`))
    const history = async (who: typeof owner) =>
      ((await who("GET", `/cards/${cardId}`)).json as { events: { type: string; actor: string; actorName: string | null }[] }).events.find((e) => e.type === "answered")!
    expect((await history(owner)).actorName).toBe(GUEST)
    expect((await history(guest)).actorName).toBeNull()

    // The owner's own answer reads as before.
    expect((await owner("POST", `/cards/${cardId}/answer`, { choice: "Wait" })).status).toBe(200)
    expect((await ownerAgent("get_card", { card_id: cardId })).text).toContain("The user's answer")

    // ---- reopen puts it back, and it can push again ----
    db.prepare(`INSERT OR REPLACE INTO card_notified (person, card_id, at) VALUES ('me', ?, 1)`).run(cardId)
    expect((await ownerAgent("reopen", { card_id: cardId, reason: "New facts" })).text).toContain("back with the user")
    expect(db.prepare(`SELECT COUNT(*) AS n FROM card_notified WHERE card_id = ?`).get(cardId)).toEqual({ n: 0 })
    expect(db.prepare(`SELECT answered_by FROM cards WHERE id = ?`).get(cardId)).toEqual({ answered_by: null })

    // ---- a member moves notes only within the shared project ----
    expect((await guest("POST", `/feedback/items/${itemId}/move`, { projectId: "beta" })).status).toBe(403)
    expect((await guestAgent("feedback_update", { item_id: itemId, project: "beta" })).text).toMatch(/not moved/)
    expect((await guest("POST", `/feedback/items/${itemId}/move`, { threadId: thread2.id })).status).toBe(200)
    expect(db.prepare(`SELECT thread_id FROM feedback_items WHERE id = ?`).get(itemId)).toEqual({ thread_id: thread2.id })
    // The owner moves their own note anywhere they can see.
    const guestThread = (db.prepare(`SELECT id FROM feedback_threads WHERE project_id = 'beta'`).get() as { id: number } | undefined)?.id
    expect(guestThread === undefined || (await owner("POST", `/feedback/items/${itemId}/move`, { threadId: guestThread })).status === 404).toBe(true)
    expect((await owner("POST", `/feedback/items/${itemId}/move`, { threadId: thread.id })).status).toBe(200)
    // Linking and unlinking work once both sides are visible.
    expect(((await guest("DELETE", `/relations/${relId}`)).json as { ok: boolean }).ok).toBe(true)
  })

  it("removal guards, the model allowance, and a removed person's leftovers", async () => {
    const { db, env, signIn, api } = setup()
    const owner = api((await signIn(OWNER))!)
    await owner("POST", "/admin/invites", { email: GUEST })
    const guest = api((await signIn(GUEST))!)
    await guest("PATCH", "/settings", { voiceDailyMinutes: 10 })

    // A member has a daily allowance on the admin's model key; the admin doesn't.
    const day = new Date().toISOString().slice(0, 10)
    const guestPerson = (db.prepare(`SELECT person FROM persons WHERE email = ?`).get(GUEST) as { person: string }).person
    db.prepare(`INSERT INTO ai_usage (person, day, calls) VALUES (?, ?, ?)`).run(guestPerson, day, MEMBER_AI_DAILY)
    const send = (who: string) =>
      worker.fetch(new Request(`${ORIGIN}/api/transcribe`, { method: "POST", headers: { Cookie: who, "Content-Type": "audio/webm" }, body: new Uint8Array([1, 2, 3]) }), env, ctx)
    expect((await send((await signIn(GUEST))!)).status).toBe(429)
    expect((await send((await signIn(OWNER))!)).status).not.toBe(429)

    // Someone on ALLOWED_GITHUB shows as still allowed after removal.
    const people = (await owner("GET", "/admin/people")).json as { people: { userId: string; email: string; onAllowList: boolean }[] }
    const g = people.people.find((p) => p.email === GUEST)!
    const o = people.people.find((p) => p.email === OWNER)!
    db.prepare(`INSERT INTO account (id, accountId, providerId, userId, createdAt, updatedAt) VALUES ('ga', '42', 'github', ?, '2026-12-01', '2026-12-01')`).run(g.userId)
    db.prepare(`INSERT INTO github_logins (account_id, login, seen_at) VALUES ('42', 'someone', 1)`).run()
    expect(((await owner("GET", "/admin/people")).json as { people: { email: string; onAllowList: boolean }[] }).people.find((p) => p.email === GUEST)!.onAllowList).toBe(true)

    // With the guest as the admin, they still can't remove the original owner, or themselves.
    env.ADMINS = GUEST
    const asAdmin = api((await signIn(GUEST))!)
    const refused = await asAdmin("DELETE", `/admin/people/${o.userId}`)
    expect(refused.status).toBe(400)
    expect((refused.json as { error: string }).error).toMatch(/original owner/)
    expect((await asAdmin("DELETE", `/admin/people/${g.userId}`)).status).toBe(400)
    env.ADMINS = undefined

    // Removed: their settings and push bookkeeping go too, so the scheduler stops working through them.
    expect((await owner("DELETE", `/admin/people/${g.userId}`)).json).toMatchObject({ stillAllowed: true })
    expect(db.prepare(`SELECT COUNT(*) AS n FROM settings WHERE person = ?`).get(guestPerson)).toEqual({ n: 0 })
    expect(db.prepare(`SELECT COUNT(*) AS n FROM github_logins`).get()).toEqual({ n: 0 })
  })

  it("profile and the admin's overview (#192): everyone sees their own profile; only the admin sees people, usage and resends", async () => {
    const { db, signIn, api, mcp } = setup()
    const owner = api((await signIn(OWNER))!)
    await mcp(((await owner("POST", "/tokens", { name: "laptop" })).json as { token: string }).token)("ask", ASK)
    await owner("POST", "/admin/invites", { email: GUEST })
    const guest = api((await signIn(GUEST))!)
    await guest("PATCH", "/settings", { voiceDailyMinutes: 10 })
    expect((await owner("POST", "/projects/alpha/members", { email: GUEST })).status).toBe(200)

    // Profiles: your own role, how you sign in, and when you joined.
    const mine = (await owner("GET", "/profile")).json as Record<string, unknown>
    expect(mine).toMatchObject({ email: OWNER, admin: true, owner: true, signIn: ["email"], githubLogin: null })
    expect(typeof mine.joinedAt).toBe("number")
    expect((await guest("GET", "/profile")).json).toMatchObject({ email: GUEST, admin: false, owner: false, signIn: ["email"] })

    // Renaming: trimmed, checked, and shown everywhere the name is read.
    expect((await guest("PATCH", "/profile", { name: "  " })).status).toBe(400)
    expect((await guest("PATCH", "/profile", { name: "x".repeat(61) })).status).toBe(400)
    expect((await guest("PATCH", "/profile", { name: "  Guest \n  Person " })).json).toMatchObject({ name: "Guest Person" })
    expect(((await guest("GET", "/me")).json as { user: { name: string } }).user.name).toBe("Guest Person")

    // A member gets 403 on every admin endpoint.
    const pending = ((await owner("POST", "/admin/invites", { email: "later@example.com" })).json as { id: number }).id
    expect((await guest("GET", "/admin/people")).status).toBe(403)
    expect((await guest("POST", `/admin/invites/${pending}/resend`)).status).toBe(403)
    expect((await guest("DELETE", `/admin/invites/${pending}`)).status).toBe(403)

    // The admin's overview: roles, the projects each person can see, last active, and today's use against limits.
    const guestPerson = (db.prepare(`SELECT person FROM persons WHERE email = ?`).get(GUEST) as { person: string }).person
    const t = Date.now()
    db.prepare(`INSERT INTO voice_calls (person, started_at, ended_at, seconds) VALUES (?, ?, ?, 120)`).run(guestPerson, t - 1000, t)
    db.prepare(`INSERT INTO ai_usage (person, day, calls) VALUES (?, ?, 7)`).run(guestPerson, new Date().toISOString().slice(0, 10))
    type P = { email: string; name: string; lastActiveAt: number | null; usage: Record<string, unknown> }
    const people = ((await owner("GET", "/admin/people")).json as { people: P[] }).people
    expect(people.find((p) => p.email === OWNER)).toMatchObject({ admin: true, owner: true, projects: [{ id: "alpha", role: "owner" }], usage: { modelCap: null } })
    const g = people.find((p) => p.email === GUEST)!
    expect(g).toMatchObject({ name: "Guest Person", admin: false, owner: false, projects: [{ id: "alpha", role: "member" }] })
    expect(g.usage).toEqual({ callSeconds: 120, callCapMinutes: 10, callsOn: true, modelCalls: 7, modelCap: MEMBER_AI_DAILY })
    expect(g.lastActiveAt).toBeGreaterThan(t - 60_000)

    // Resending: only a pending email invite.
    expect((await owner("POST", `/admin/invites/${pending}/resend`)).json).toEqual({ emailed: true })
    const gh = ((await owner("POST", "/admin/invites", { github: "octo" })).json as { id: number }).id
    expect((await owner("POST", `/admin/invites/${gh}/resend`)).status).toBe(400)
    const accepted = (db.prepare(`SELECT id FROM invites WHERE email = ?`).get(GUEST) as { id: number }).id
    expect((await owner("POST", `/admin/invites/${accepted}/resend`)).status).toBe(400)
    expect((await owner("POST", `/admin/invites/999999/resend`)).status).toBe(404)
  })

  it("a GitHub invite is tied to the first account that uses it", async () => {
    const { env } = setup()
    await env.DB.prepare(`INSERT INTO invites (github, invited_by, created_at) VALUES ('octo', 'me', 1)`).run()
    expect(await githubInvited(env, "Octo", "1")).toBe(true)
    expect(await githubInvited(env, "octo", "1")).toBe(true)
    // Someone else who later holds the login (a rename) doesn't get in on it.
    expect(await githubInvited(env, "octo", "2")).toBe(false)
    // The bootstrap list still works.
    expect(await githubInvited(env, "someone", "3")).toBe(true)
  })
})
