import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { getAuth } from "./auth"
import type { Env } from "./env"
import { parseCookies, readSession, verifySigned } from "./session"
import { fakeD1 } from "./test/fake-d1"
import worker from "./index"

const HTTP = "http://localhost:5173"
const HTTPS = "https://norte.example.com"
const EMAIL = "tester@example.com"
const DAY = 24 * 60 * 60 * 1000
let n = 0

/** A database with the migrations applied, and a person signed in with a magic link like the phone does. */
async function signedIn(origin = HTTP, callbackURL = "/") {
  const { db, DB, counter } = fakeD1()
  db.exec(`CREATE TABLE _norte_migrations (name TEXT PRIMARY KEY, at INTEGER NOT NULL)`)
  for (const f of readdirSync("migrations").sort()) {
    db.exec(readFileSync(join("migrations", f), "utf8"))
    db.prepare(`INSERT INTO _norte_migrations (name, at) VALUES (?, 0)`).run(f)
  }
  const env = {
    DB,
    BETTER_AUTH_SECRET: `session-test-${++n}-${"x".repeat(32)}`,
    ALLOWED_EMAILS: EMAIL,
    ALLOWED_GITHUB: "someone",
    EMAIL_FROM: "Norte <norte@example.com>",
    DEV_MODE: "false",
  } as unknown as Env
  const auth = getAuth(env, origin)
  let link = ""
  const log = vi.spyOn(console, "log").mockImplementation((m: string) => {
    link = String(m).match(/magic link for .*?: (\S+)/)?.[1] ?? link
  })
  await auth.handler(
    new Request(`${origin}/api/auth/sign-in/magic-link`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ email: EMAIL, callbackURL }) }),
  )
  log.mockRestore()
  const res = await auth.handler(new Request(link.replace(/^https?:\/\/[^/]+/, origin), { redirect: "manual" }))
  const cookies = res.headers.getSetCookie().map((c) => c.split(";")[0])
  const token = cookies.find((c) => c.includes("session_token"))!
  const headers = (cookie: string) => new Headers({ Cookie: cookie })
  const baGet = (cookie: string) => auth.api.getSession({ headers: headers(cookie) })
  const user = db.prepare(`SELECT id FROM "user" WHERE email = ?`).get(EMAIL) as { id: string }
  return { db, env, counter, origin, token, all: cookies.join("; "), headers, baGet, userId: user.id, link, location: res.headers.get("location") }
}

const setExpiry = (db: ReturnType<typeof fakeD1>["db"], ms: number) => db.prepare(`UPDATE "session" SET expiresAt = ?`).run(new Date(ms).toISOString())

afterEach(() => vi.useRealTimers())

describe("readSession: the API's session check without Better Auth (#83)", () => {
  it("accepts the cookie Better Auth set, and agrees on who it is", async () => {
    const s = await signedIn()
    const mine = await readSession(s.env, s.headers(s.token), s.origin)
    const theirs = await s.baGet(s.token)
    expect(mine?.user).toEqual({ id: s.userId, name: theirs!.user.name, email: EMAIL, image: null })
    expect(mine?.session.id).toBe(theirs!.session.id)
  })

  it("reads D1 on every request, so a deleted session stops at once", async () => {
    const s = await signedIn()
    const before = s.counter.queries
    expect(await readSession(s.env, s.headers(s.token), s.origin)).toBeTruthy()
    expect(await readSession(s.env, s.headers(s.token), s.origin)).toBeTruthy()
    expect(s.counter.queries - before).toBe(2)
    s.db.exec(`DELETE FROM "session"`)
    expect(await readSession(s.env, s.headers(s.token), s.origin)).toBeNull()
  })

  it("refuses a missing cookie, a bad signature, another secret and a forged token", async () => {
    const s = await signedIn()
    expect(await readSession(s.env, new Headers(), s.origin)).toBeNull()
    expect(await readSession(s.env, s.headers("other=1"), s.origin)).toBeNull()
    const [name, value] = [s.token.slice(0, s.token.indexOf("=")), decodeURIComponent(s.token.slice(s.token.indexOf("=") + 1))]
    const [tok, sig] = [value.slice(0, value.lastIndexOf(".")), value.slice(value.lastIndexOf(".") + 1)]
    const flipped = sig[0] === "A" ? `B${sig.slice(1)}` : `A${sig.slice(1)}`
    for (const bad of [`${tok}.${flipped}`, `${tok}x.${sig}`, tok, `${tok}.`, `${tok}.${"=".repeat(44)}`]) {
      const cookie = `${name}=${encodeURIComponent(bad)}`
      expect(await readSession(s.env, s.headers(cookie), s.origin)).toBeNull()
      expect(await s.baGet(cookie)).toBeNull()
    }
    expect(await readSession({ ...s.env, BETTER_AUTH_SECRET: `another-${"y".repeat(40)}` }, s.headers(s.token), s.origin)).toBeNull()
    expect(await readSession({ ...s.env, BETTER_AUTH_SECRET: "" }, s.headers(s.token), s.origin)).toBeNull()
  })

  it("hands expired and refresh-due sessions to Better Auth", async () => {
    const s = await signedIn()
    setExpiry(s.db, Date.now() - 1000)
    expect(await readSession(s.env, s.headers(s.token), s.origin)).toBeUndefined()
    expect(await s.baGet(s.token)).toBeNull()

    const r = await signedIn()
    setExpiry(r.db, Date.now() + 30 * DAY) // older than a day: Better Auth extends it
    expect(await readSession(r.env, r.headers(r.token), r.origin)).toBeUndefined()
    setExpiry(r.db, Date.now() + 89.5 * DAY) // fresh
    expect(await readSession(r.env, r.headers(r.token), r.origin)).toBeTruthy()
  })

  it("hands \"don't remember me\" and the other cookie name to Better Auth", async () => {
    const s = await signedIn()
    expect(await readSession(s.env, s.headers(`${s.token}; better-auth.dont_remember=x`), s.origin)).toBeUndefined()
    // Over https Better Auth names the cookie __Secure-…; the plain name alone isn't ours to judge.
    expect(await readSession(s.env, s.headers(s.token), HTTPS)).toBeUndefined()

    const h = await signedIn(HTTPS)
    expect(h.token.startsWith("__Secure-better-auth.session_token=")).toBe(true)
    expect(await readSession(h.env, h.headers(h.token), HTTPS)).toBeTruthy()
    // Only the plain name over https: Better Auth decides (and says no).
    expect(await readSession(h.env, h.headers(h.token.replace("__Secure-", "")), HTTPS)).toBeUndefined()
    expect(await h.baGet(h.token.replace("__Secure-", ""))).toBeNull()
  })

  it("parses cookies like better-call", () => {
    expect([...parseCookies(`a=1; b="2"; a=3; c=%41%42; d=%E0%A4%A; e`)]).toEqual([
      ["a", "1"],
      ["b", "2"],
      ["c", "AB"],
      ["d", "%E0%A4%A"],
    ])
  })

  it("verifies only well-formed signatures", async () => {
    expect(await verifySigned("abc", "secret")).toBeNull()
    expect(await verifySigned(".x", "secret")).toBeNull()
    expect(await verifySigned(`abc.${"!".repeat(43)}=`, "secret")).toBeNull()
  })
})

describe("the API with the new session check (#83)", () => {
  const call = (env: Env, path: string, cookie?: string) =>
    worker.fetch(new Request(`${HTTP}${path}`, { headers: cookie ? { Cookie: cookie } : {} }), env, { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext)

  it("serves a signed-in person and refuses everyone else", async () => {
    const s = await signedIn()
    const me = await call(s.env, "/api/me", s.all)
    expect(me.status).toBe(200)
    expect(((await me.json()) as { user: { email: string } }).user.email).toBe(EMAIL)
    expect((await call(s.env, "/api/home")).status).toBe(401)
    expect((await call(s.env, "/api/home", "better-auth.session_token=forged.token")).status).toBe(401)
    s.db.exec(`DELETE FROM "session"`)
    expect((await call(s.env, "/api/home", s.all)).status).toBe(401)
  })

  it("stops a revoked session at once, even through Better Auth's fallback", async () => {
    // Review of #135: a "don't remember me" cookie sends the request to Better Auth, whose 5-minute cookie
    // cache would trust the signed session_data cookie without reading D1. The fallback turns that cache off.
    const s = await signedIn()
    expect((await call(s.env, "/api/home", `${s.all}; better-auth.dont_remember=x`)).status).toBe(200)
    s.db.exec(`DELETE FROM "session"`)
    expect((await call(s.env, "/api/home", s.all)).status).toBe(401)
    expect((await call(s.env, "/api/home", `${s.all}; better-auth.dont_remember=x`)).status).toBe(401)
  })

  it("still refreshes a day-old session through Better Auth", async () => {
    const s = await signedIn()
    setExpiry(s.db, Date.now() + 30 * DAY)
    expect((await call(s.env, "/api/home", s.token)).status).toBe(200)
    const { expiresAt } = s.db.prepare(`SELECT expiresAt FROM "session"`).get() as { expiresAt: string }
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now() + 89 * DAY)
  })

  it("lets Better Auth clear an expired session", async () => {
    const s = await signedIn()
    setExpiry(s.db, Date.now() - 1000)
    expect((await call(s.env, "/api/home", s.token)).status).toBe(401)
    expect((s.db.prepare(`SELECT COUNT(*) AS n FROM "session"`).get() as { n: number }).n).toBe(0)
  })

  it("keeps the project icon routes behind the session check (#131)", async () => {
    const s = await signedIn()
    s.db.exec(`INSERT INTO projects (id, name, created_at, last_activity_at) VALUES ('p', 'P', 1, 1)`)
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const send = (method: string, cookie?: string) =>
      worker.fetch(
        new Request(`${HTTP}/api/projects/p/icon`, {
          method,
          headers: { ...(cookie ? { Cookie: cookie } : {}), ...(method === "PUT" ? { "Content-Type": "image/png", "Content-Length": String(png.length) } : {}) },
          body: method === "PUT" ? png : undefined,
        }),
        s.env,
        { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext,
      )
    for (const m of ["GET", "PUT", "DELETE"]) expect([m, (await send(m)).status]).toEqual([m, 401])
    expect((await send("PUT", s.all)).status).toBe(200)
    const got = await send("GET", s.all)
    expect(got.status).toBe(200)
    expect(got.headers.get("Content-Type")).toBe("image/png")
    // Another person's project with the same bytes stays unreadable: GET is scoped to the person.
    s.db.exec(`UPDATE projects SET person = 'someone-else' WHERE id = 'p'`)
    expect((await send("GET", s.all)).status).toBe(404)
    s.db.exec(`UPDATE projects SET person = 'me' WHERE id = 'p'`)
    expect((await send("DELETE", s.all)).status).toBe(200)
    expect((await send("GET", s.all)).status).toBe(404)
  })
})

describe("a share made while signed out comes back after a magic link (#148)", () => {
  it("keeps the link short and lands on the share page with its id", async () => {
    const s = await signedIn(HTTP, "/share?s=abcdefgh1234")
    expect(s.link.length).toBeLessThan(2000)
    expect(s.location).toBe(`${HTTP}/share?s=abcdefgh1234`)
    expect(s.token).toBeTruthy()
  })
})
