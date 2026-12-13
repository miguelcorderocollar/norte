import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { getAuth } from "./auth"
import { MAX_UNAPPROVED_CLIENTS, RECENT_UNAPPROVED_SQL, registrationOpen } from "./connections"
import type { Env } from "./env"
import { fakeD1 } from "./test/fake-d1"

const ORIGIN = "http://localhost:5173"
const DAY = 24 * 60 * 60 * 1000
let n = 0

function setup() {
  const { db, DB, counter } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  db.exec(`INSERT INTO "user" (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('u1', 'Me', 'me@example.com', 1, '2026-01-01', '2026-01-01')`)
  // A new secret per test: getAuth caches one instance per configuration, and each test has its own database.
  const env = { DB, BETTER_AUTH_SECRET: `test-secret-${++n}-${"x".repeat(32)}`, ALLOWED_GITHUB: "someone", EMAIL_FROM: "Norte <norte@example.com>" } as unknown as Env
  const clients = (count: number, ageMs = 0, prefix = "c") => {
    const at = new Date(Date.now() - ageMs).toISOString()
    const insert = db.prepare(`INSERT INTO "oauthClient" (id, clientId, name, redirectUris, createdAt) VALUES (?, ?, 'Script', '["https://x/cb"]', ?)`)
    for (let i = 0; i < count; i++) insert.run(`${prefix}${i}`, `${prefix}${i}`, at)
  }
  const register = () =>
    getAuth(env, ORIGIN).handler(
      new Request(`${ORIGIN}/api/auth/oauth2/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: ORIGIN },
        body: JSON.stringify({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none" }),
      }),
    )
  const count = () => (db.prepare(`SELECT COUNT(*) AS n FROM "oauthClient"`).get() as { n: number }).n
  return { db, env, counter, clients, register, count }
}

describe("open OAuth registration is capped (#116)", () => {
  it("registers below the cap", async () => {
    const { env, clients, register, count } = setup()
    clients(MAX_UNAPPROVED_CLIENTS - 1)
    expect(await registrationOpen(env)).toBe(true)
    const res = await register()
    expect(res.status).toBe(201)
    expect(await res.json()).toMatchObject({ client_name: "Claude", client_id: expect.any(String) })
    expect(count()).toBe(MAX_UNAPPROVED_CLIENTS)
  })

  it("refuses with 429 and writes nothing at the cap", async () => {
    const { env, counter, clients, register, count } = setup()
    clients(MAX_UNAPPROVED_CLIENTS)
    expect(await registrationOpen(env)).toBe(false)
    const res = await register()
    expect(res.status).toBe(429)
    expect(await res.json()).toMatchObject({ error: "too_many_registrations" })
    expect(count()).toBe(MAX_UNAPPROVED_CLIENTS)
    // Once full, later refusals don't query D1 at all, so a flood can't spend the daily reads either.
    const before = counter.queries
    expect((await register()).status).toBe(429)
    expect(counter.queries).toBe(before)
  })

  it("doesn't count clients older than a day or ever approved", async () => {
    const { db, env, clients, register } = setup()
    clients(MAX_UNAPPROVED_CLIENTS, DAY + 60_000, "old")
    clients(MAX_UNAPPROVED_CLIENTS - 1, 0, "new")
    // Three recent clients that were approved, each one way: consent, refresh token, or a use/revoke row.
    clients(3, 0, "ok")
    db.exec(`INSERT INTO "oauthConsent" (id, clientId, userId, scopes, createdAt, updatedAt) VALUES ('k', 'ok0', 'u1', 'read', '2026-12-01', '2026-12-01')`)
    db.exec(`INSERT INTO "oauthRefreshToken" (id, token, clientId, userId, expiresAt, createdAt, scopes) VALUES ('r', 'rt', 'ok1', 'u1', '2027-01-01', '2026-12-01', 'read')`)
    db.exec(`INSERT INTO mcp_client_use (client_id, last_used_at, revoked_at) VALUES ('ok2', NULL, 1)`)
    expect(await registrationOpen(env)).toBe(true)
    expect((await register()).status).toBe(201)
    // That registration was the last one under the cap.
    expect((await register()).status).toBe(429)
  })

  it("counts through indexes, never scanning a whole table", () => {
    const { db } = setup()
    const plan = db
      .prepare(`EXPLAIN QUERY PLAN ${RECENT_UNAPPROVED_SQL}`)
      .all("2026-12-12T00:00:00.000Z", MAX_UNAPPROVED_CLIENTS)
      .map((r) => (r as { detail: string }).detail)
    expect(plan.join("\n")).toContain("oauthClient_createdAt_idx")
    expect(plan.filter((d) => /^SCAN \w+$/.test(d) && !d.includes("SUBQUERY"))).toEqual([])
  })
})
