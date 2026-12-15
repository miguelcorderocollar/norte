import { MCP_SCOPE_IDS } from "@shared/model"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { describe, expect, it } from "vitest"
import { getProject, listProjects, listCards } from "./cards"
import type { Env } from "./env"
import { buildServer } from "./mcp"
import { ICON_MAX_BYTES, checkIcon, getProjectIcon, removeIconFromApp, setIconFromApp } from "./project-icon"
import { fakeD1 } from "./test/fake-d1"

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const SVG = new TextEncoder().encode(`<?xml version="1.0"?>\n<!-- logo -->\n<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>`)
const HTML = new TextEncoder().encode(`<!doctype html><html><body><script>alert(1)</script></body></html>`)
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))

async function setup() {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  const env = { DB, VIEWER: { person: "me", userId: null } } as unknown as Env
  const server = buildServer(env, { name: "test", scopes: new Set(MCP_SCOPE_IDS) }, { waitUntil() {} } as unknown as ExecutionContext)
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: "t", version: "1" })
  await Promise.all([server.connect(a), client.connect(b)])
  const call = async (args: Record<string, unknown>) => {
    const r = (await client.callTool({ name: "set_project", arguments: args })) as { content: { text: string }[]; isError?: boolean }
    return { text: r.content[0].text, isError: !!r.isError }
  }
  return { db, env, call }
}

describe("icon validation", () => {
  it("accepts PNG, WebP, JPEG and SVG by their bytes", () => {
    expect(checkIcon(PNG, "image/png")).toEqual({ ok: true, type: "image/png" })
    expect(checkIcon(SVG, "image/svg+xml")).toEqual({ ok: true, type: "image/svg+xml" })
    expect(checkIcon(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1]), "image/jpeg")).toMatchObject({ ok: true, type: "image/jpeg" })
    const webp = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ")
    expect(checkIcon(webp)).toMatchObject({ ok: true, type: "image/webp" })
  })
  it("rejects HTML, even when it claims to be an image", () => {
    expect(checkIcon(HTML, "image/svg+xml")).toMatchObject({ ok: false })
    expect(checkIcon(HTML, "image/png")).toMatchObject({ ok: false })
    expect(checkIcon(new TextEncoder().encode("<html><svg></svg></html>"))).toMatchObject({ ok: false })
  })
  it("rejects a declared type that disagrees with the bytes", () => {
    expect(checkIcon(PNG, "image/jpeg")).toMatchObject({ ok: false, error: expect.stringContaining("bytes are image/png") })
  })
  it("rejects over 64 KB and empty", () => {
    const big = new Uint8Array(ICON_MAX_BYTES + 1)
    big.set(PNG)
    expect(checkIcon(big)).toMatchObject({ ok: false, error: expect.stringContaining("64 KB") })
    expect(checkIcon(new Uint8Array(0))).toMatchObject({ ok: false })
    const exact = new Uint8Array(ICON_MAX_BYTES)
    exact.set(PNG)
    expect(checkIcon(exact).ok).toBe(true)
  })
})

describe("project image storage", () => {
  it("returns an iconUrl with v and no bytes in project and card payloads", async () => {
    const { env, call } = await setup()
    await call({ project: "p", name: "P" })
    expect((await getProject(env, "p"))!.iconUrl).toBeNull()
    const v = await setIconFromApp(env, "p", PNG, "image/png")
    const p = (await getProject(env, "p"))!
    expect(p.iconUrl).toBe(`/api/projects/p/icon?v=${v}`)
    const json = JSON.stringify([p, await listProjects(env)])
    expect(json).not.toContain("data")
    expect(json).not.toContain("137,80")
    const stored = await getProjectIcon(env, "p")
    expect(stored!.contentType).toBe("image/png")
    expect([...stored!.data]).toEqual([...PNG])
    expect(await listCards(env, {})).toBeDefined()
  })

  it("is scoped to the person: another person's project has no readable icon", async () => {
    const { env, db, call } = await setup()
    await call({ project: "p", name: "P" })
    await setIconFromApp(env, "p", PNG, "image/png")
    db.exec(`UPDATE projects SET person = 'someone-else' WHERE id = 'p'`)
    expect(await getProjectIcon(env, "p")).toBeNull()
    expect(await setIconFromApp(env, "p", PNG, "image/png")).toBeNull()
    expect(await removeIconFromApp(env, "p")).toBe(false)
  })

  it("a new upload changes v", async () => {
    const { env, call } = await setup()
    await call({ project: "p" })
    const a = await setIconFromApp(env, "p", PNG, "image/png")
    const b = await setIconFromApp(env, "p", SVG, "image/svg+xml")
    expect(b).not.toBe(a)
    expect((await getProjectIcon(env, "p"))!.contentType).toBe("image/svg+xml")
  })
})

describe("set_project icon", () => {
  it("sets and replaces the image until the user uploads", async () => {
    const { env, call } = await setup()
    const r = await call({ project: "p", name: "P", icon: { data: b64(PNG), content_type: "image/png" } })
    expect(r.text).toContain("Set the project image")
    expect((await getProject(env, "p"))!.iconUrl).toContain("/api/projects/p/icon?v=")
    await call({ project: "p", icon: { data: b64(SVG), content_type: "image/svg+xml" } })
    expect((await getProjectIcon(env, "p"))!.contentType).toBe("image/svg+xml")
  })

  it("refuses after the user uploaded, and after they removed", async () => {
    const { env, call } = await setup()
    await call({ project: "p", icon: { data: b64(PNG), content_type: "image/png" } })
    await setIconFromApp(env, "p", SVG, "image/svg+xml")
    const r = await call({ project: "p", description: "d", icon: { data: b64(PNG), content_type: "image/png" } })
    expect(r.text).toContain("The user has set or removed this project's image in the app")
    expect(r.text).toContain("Other fields were saved")
    expect((await getProjectIcon(env, "p"))!.contentType).toBe("image/svg+xml")
    await removeIconFromApp(env, "p")
    expect((await getProject(env, "p"))!.iconUrl).toBeNull()
    const r2 = await call({ project: "p", icon: { data: b64(PNG), content_type: "image/png" } })
    expect(r2.text).toContain("The user has set or removed")
    expect(await getProjectIcon(env, "p")).toBeNull()
  })

  it("rejects bad data and changes nothing", async () => {
    const { env, call } = await setup()
    expect((await call({ project: "p", name: "X", icon: { data: b64(HTML), content_type: "image/png" } })).text).toContain("Nothing changed")
    expect((await call({ project: "p", name: "X", icon: { data: "not base64!!", content_type: "image/png" } })).text).toContain("Nothing changed")
    expect((await call({ project: "p", name: "X", icon: { data: b64(new Uint8Array(ICON_MAX_BYTES + 1).fill(1)), content_type: "image/png" } })).text).toContain("64 KB")
    expect(await getProject(env, "p")).toBeNull()
  })
})
