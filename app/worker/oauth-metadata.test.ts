import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import type { Env } from "./env"
import { oauthMetadata } from "./oauth-metadata"
import { fakeD1 } from "./test/fake-d1"

const show = async (r: Response) => ({ status: r.status, headers: Object.fromEntries([...r.headers].sort()), body: await r.text() })

describe("OAuth discovery without Better Auth (#83)", () => {
  it("answers exactly as Better Auth does, and leaves everything else to it", async () => {
    const { getAuth } = await import("./auth")
    const { db, DB } = fakeD1()
    for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
    const paths = [
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-authorization-server/api/auth",
      "/.well-known/oauth-authorization-server",
      "/.well-known/openid-configuration/api/auth",
      "/.well-known/oauth-protected-resource/mcp/",
      "/.well-known/other",
    ]
    let answered = 0
    for (const [url, origin] of [["", "http://localhost:8787"], ["https://norte.example.com", "http://localhost:8787"], ["https://norte.example.com/", "https://norte.example.com"]]) {
      const env = { DB, BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-0123", BETTER_AUTH_URL: url } as unknown as Env
      for (const path of paths)
        for (const method of ["GET", "HEAD", "OPTIONS", "POST"]) {
          const quick = oauthMetadata(env, origin, method, path)
          if (!quick) continue
          answered++
          const slow = await getAuth(env, origin).handler(new Request(origin + path, { method }))
          expect(await show(quick), `${method} ${path} (${url || origin})`).toEqual(await show(slow))
        }
    }
    // GET and HEAD on the three documents' paths, for each of the three setups.
    expect(answered).toBe(3 * 3 * 2)
  })
})
