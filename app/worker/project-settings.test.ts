import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { archiveBlocker, askCard, getProject, listCards, listProjects, parseProjectPatch, updateProjectSettings } from "./cards"
import type { Env } from "./env"
import { autonomyText, guidelinesNotice } from "./stage"
import { fakeD1 } from "./test/fake-d1"

function setup() {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  return { db, env: { DB, VIEWER: { person: "me", userId: null } } as unknown as Env }
}
const ask = { type: "question" as const, ask: "Which colour?", why: "w", defaultAction: "blue", kind: "design" as const, effort: "tap" as const }

describe("project settings", () => {
  it("new projects start with merge and deploy on, the rest off", async () => {
    const { env } = setup()
    await askCard(env, { ...ask, project: "p" })
    const p = (await getProject(env, "p"))!
    expect(p).toMatchObject({ allowMerge: true, allowDeploy: true, allowProdData: false, allowSpend: false, muted: false, inCalls: true, applyDefaults: false, defaultWaitDays: null, archivedAt: null })
  })

  it("uses the project's default wait unless the agent passes one", async () => {
    const { env } = setup()
    await askCard(env, { ...ask, project: "p" })
    await updateProjectSettings(env, "p", { defaultWaitDays: 3, applyDefaults: true })
    const r = await askCard(env, { ...ask, project: "p", ask: "Another unrelated thing to decide today" })
    const r2 = await askCard(env, { ...ask, project: "p", ask: "Third unrelated topic about deployment", defaultInDays: 1 })
    if (r.outcome !== "created" || r2.outcome !== "created") throw new Error("expected created")
    const day = 86_400_000
    expect(Math.round((r.card.defaultAt! - r.card.createdAt) / day)).toBe(3)
    expect(Math.round((r2.card.defaultAt! - r2.card.createdAt) / day)).toBe(1)
  })

  it("won't archive a project that has waiting cards", async () => {
    const { db, env } = setup()
    await askCard(env, { ...ask, project: "p" })
    expect(await archiveBlocker(env, "p")).toBe("Answer or withdraw its 1 waiting card first.")
    db.exec(`UPDATE cards SET status = 'answered'`)
    expect(await archiveBlocker(env, "p")).toBeNull()
  })

  it("refuses ask on an archived project and restores it", async () => {
    const { db, env } = setup()
    await askCard(env, { ...ask, project: "p" })
    db.exec(`UPDATE cards SET status = 'answered'`)
    await updateProjectSettings(env, "p", { archived: true })
    expect((await askCard(env, { ...ask, project: "p", ask: "Something else entirely new" })).outcome).toBe("archived")
    expect(await listProjects(env)).toHaveLength(0)
    expect(await listProjects(env, { includeArchived: true })).toHaveLength(1)
    expect(await listCards(env, { status: ["answered"] })).toHaveLength(0)
    await updateProjectSettings(env, "p", { archived: false })
    expect(await listProjects(env)).toHaveLength(1)
    expect(await listCards(env, { status: ["answered"] })).toHaveLength(1)
  })

  it("filters muted and call-less projects where asked", async () => {
    const { env } = setup()
    await askCard(env, { ...ask, project: "p" })
    await updateProjectSettings(env, "p", { muted: true, inCalls: false })
    expect(await listCards(env, { status: ["waiting"] })).toHaveLength(1)
    expect(await listCards(env, { status: ["waiting"], excludeMuted: true })).toHaveLength(0)
    expect(await listCards(env, { status: ["waiting"], callsOnly: true })).toHaveLength(0)
  })

  it("validates patches", () => {
    expect(parseProjectPatch({ muted: "yes" }).ok).toBe(false)
    expect(parseProjectPatch({ defaultWaitDays: 0 }).ok).toBe(false)
    expect(parseProjectPatch({ spendCapUsd: -1 }).ok).toBe(false)
    expect(parseProjectPatch({ muted: true, defaultWaitDays: null, spendCapUsd: 50, archived: false }).ok).toBe(true)
  })

  it("tells agents what is off, and shows it again after a change", () => {
    const base = { id: "p", stage: "live" as const, guidelines: null, allowMerge: false, allowDeploy: false, allowProdData: false, allowSpend: true, spendCapUsd: 20 }
    expect(autonomyText(base)).toContain("merge PRs: no, ask with a card first")
    expect(autonomyText(base)).toContain("spend money: yes, up to $20 a month")
    const first = guidelinesNotice(base, null)
    expect(guidelinesNotice(base, first.stamp).text).toBe("")
    expect(guidelinesNotice({ ...base, allowMerge: true }, first.stamp).text).toContain("merge PRs: yes")
  })
})

describe("parseProjectPatch: icon and accent", () => {
  it("keeps a valid icon and accent, clears with null, and refuses anything else", () => {
    expect(parseProjectPatch({ icon: "rocket", accent: "chart-2" })).toEqual({ ok: true, patch: { icon: "rocket", accent: "chart-2" } })
    expect(parseProjectPatch({ icon: null, accent: null })).toEqual({ ok: true, patch: { icon: null, accent: null } })
    expect(parseProjectPatch({ icon: "<script>" }).ok).toBe(false)
    expect(parseProjectPatch({ accent: "red-500" }).ok).toBe(false)
  })
})
