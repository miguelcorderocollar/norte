import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { isAdmin, needsAdmin } from "./admin"
import { getAuth } from "./auth"
import type { Env } from "./env"
import type { SignedIn } from "./session"
import { fakeD1 } from "./test/fake-d1"
import worker from "./index"

const ORIGIN = "http://localhost:5173"
const OWNER = "owner@example.com"
const GUEST = "guest@example.com"
const ctx = {
  waitUntil() {},
  passThroughOnException() {},
} as unknown as ExecutionContext
let n = 0

function setup(extra: Partial<Env> = {}) {
  const { db, DB } = fakeD1()
  db.exec(`CREATE TABLE _norte_migrations (name TEXT PRIMARY KEY, at INTEGER NOT NULL)`)
  for (const f of readdirSync("migrations").sort()) {
    db.exec(readFileSync(join("migrations", f), "utf8"))
    db.prepare(`INSERT INTO _norte_migrations (name, at) VALUES (?, 0)`).run(f)
  }
  const env = {
    DB,
    BETTER_AUTH_SECRET: `admin-test-${++n}-${"x".repeat(32)}`,
    ALLOWED_EMAILS: `${OWNER},${GUEST}`,
    ALLOWED_GITHUB: "someone",
    EMAIL_FROM: "Norte <norte@example.com>",
    DEV_MODE: "false",
    ...extra,
  } as unknown as Env
  return { db, env }
}

/** Sign in by magic link like the phone does; returns the session cookie. */
async function signIn(env: Env, email: string) {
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
    })
  )
  log.mockRestore()
  const res = await auth.handler(new Request(link, { redirect: "manual" }))
  return res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .find((c) => c.includes("session_token"))!
}

const call = async (env: Env, cookie: string, method: string, path: string, body?: unknown) => {
  const res = await worker.fetch(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    ctx
  )
  return {
    status: res.status,
    json: (await res.json()) as Record<string, unknown>,
  }
}

const person = (id: string, email: string): SignedIn => ({
  session: { id: "s", userId: id, expiresAt: new Date() },
  user: { id, name: "x", email, image: null },
})

describe("admin (#167)", () => {
  it("is the first person who signed in when ADMINS is unset", async () => {
    const { db, env } = setup()
    db.exec(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('b', 'B', '${GUEST}', 1, '2026-12-02T00:00:00.000Z', '2026-12-02T00:00:00.000Z')`)
    db.exec(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('a', 'A', '${OWNER}', 1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`)
    expect(await isAdmin(env, person("a", OWNER))).toBe(true)
    expect(await isAdmin(env, person("b", GUEST))).toBe(false)
  })

  it("follows ADMINS (emails, any case) when it's set, and nothing else", async () => {
    const { env } = setup({
      ADMINS: ` ${GUEST.toUpperCase()} , other@example.com`,
    })
    expect(await isAdmin(env, person("b", GUEST))).toBe(true)
    expect(await isAdmin(env, person("a", OWNER))).toBe(false)
  })

  it("is nobody without a session, except in local dev", async () => {
    expect(await isAdmin(setup().env, null)).toBe(false)
    expect(await isAdmin(setup({ DEV_MODE: "true" }).env, null)).toBe(true)
  })

  it("only guards picking a model other than the default", () => {
    expect(needsAdmin({ voiceModel: "gpt-realtime-2.1" })).toBeTruthy()
    expect(needsAdmin({ voiceModel: "anything" })).toBeTruthy()
    expect(needsAdmin({ voiceModel: "gpt-realtime-2.1-mini" })).toBeNull()
    expect(needsAdmin({})).toBeNull()
    expect(needsAdmin({ voiceDailyMinutes: 120 })).toBeTruthy()
    expect(needsAdmin({ voiceDailyMinutes: 10 })).toBeNull()
  })

  it("over the API: /me says who's admin, and only the admin can save Full", async () => {
    const { env } = setup()
    const owner = await signIn(env, OWNER)
    const guest = await signIn(env, GUEST)
    expect((await call(env, owner, "GET", "/api/me")).json.isAdmin).toBe(true)
    expect((await call(env, guest, "GET", "/api/me")).json.isAdmin).toBe(false)

    const refused = await call(env, guest, "PATCH", "/api/settings", {
      voiceModel: "gpt-realtime-2.1",
    })
    expect(refused.status).toBe(403)
    expect((await call(env, guest, "GET", "/api/settings")).json.voiceModel).toBe("gpt-realtime-2.1-mini")
    expect(
      (
        await call(env, guest, "PATCH", "/api/settings", {
          voiceName: "cedar",
          voiceModel: "gpt-realtime-2.1-mini",
        })
      ).status
    ).toBe(200)

    expect(
      (
        await call(env, owner, "PATCH", "/api/settings", {
          voiceModel: "gpt-realtime-2.1",
        })
      ).status
    ).toBe(200)
    // The saved setting is shared, but a guest's calls still use the mini.
    expect((await call(env, guest, "GET", "/api/voice/usage")).json.model).toBe("gpt-realtime-2.1-mini")
    expect((await call(env, owner, "GET", "/api/voice/usage")).json.model).toBe("gpt-realtime-2.1")
  })
})
