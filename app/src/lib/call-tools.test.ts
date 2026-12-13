import { beforeEach, describe, expect, it, vi } from "vitest"
import type { VoiceAction } from "@shared/voice"

const api = vi.fn()
vi.mock("./api", () => ({ api: (...a: unknown[]) => api(...a) }))
const { CallTools } = await import("./call-tools")

const thread = (id: number, o: Record<string, unknown> = {}) => ({ id, projectId: "norte", projectName: "Norte", title: `T${id}`, status: "open", updatedAt: id, ...o })
const card = { id: 7, status: "waiting", ask: "Ship it?", choices: [], projectId: "norte", projectName: "Norte" }

function setup() {
  const log: [VoiceAction, (() => Promise<unknown>) | undefined][] = []
  const chimes: string[] = []
  const tools = new CallTools({ changed: () => {}, chime: (k) => chimes.push(k), log: (a, u) => log.push([a, u]) })
  return { tools, log, chimes }
}

beforeEach(() => {
  api.mockReset()
})

describe("voice tools run on the first call", () => {
  it("snoozes at once, with no read-back, a chime and an undo", async () => {
    api.mockImplementation(async (path: string) => (path === "/cards/7" ? { card } : {}))
    const { tools, log, chimes } = setup()
    const out = await tools.run("snooze_card", { id: 7, hours: 24 })
    expect(out.status).toBe("done")
    expect(api).toHaveBeenCalledWith("/cards/7/defer", expect.objectContaining({ method: "POST" }))
    expect(chimes).toEqual(["snooze"])
    expect(log[0][0]).toMatchObject({ tool: "snooze_card", cardId: 7 })
    await log[0][1]!()
    expect(api).toHaveBeenLastCalledWith("/cards/7/defer", { method: "POST", json: { until: null } })
  })

  it("undoing a snooze restores the earlier snooze, or clears it if there was none", async () => {
    const earlier = Date.now() + 5 * 3_600_000
    api.mockImplementation(async (path: string) => (path === "/cards/7" ? { card: { ...card, deferredUntil: earlier } } : {}))
    const a = setup()
    await a.tools.run("snooze_card", { id: 7, hours: 24 })
    await a.log[0][1]!()
    expect(api).toHaveBeenLastCalledWith("/cards/7/defer", { method: "POST", json: { until: earlier } })
    // A snooze that already ran out is not restored.
    api.mockImplementation(async (path: string) => (path === "/cards/7" ? { card: { ...card, deferredUntil: Date.now() - 1000 } } : {}))
    const b = setup()
    await b.tools.run("snooze_card", { id: 7, hours: 24 })
    await b.log[0][1]!()
    expect(api).toHaveBeenLastCalledWith("/cards/7/defer", { method: "POST", json: { until: null } })
  })

  it.each([
    ["answer_card", { id: 7, text: "yes" }],
    ["decline_card", { id: 7, reason: "no" }],
  ])("%s can be undone, and puts back the snooze it cleared", async (tool, args) => {
    const snooze = Date.now() + 5 * 3_600_000
    api.mockImplementation(async (path: string) => (path === "/cards/7" ? { card: { ...card, deferredUntil: snooze } } : {}))
    const { tools, log } = setup()
    await tools.run(tool, args)
    await log[0][1]!()
    expect(api).toHaveBeenLastCalledWith("/cards/7/undo-answer", { method: "POST", json: { deferredUntil: snooze } })
  })

  it("answers at once and ignores a stray confirmed flag", async () => {
    api.mockImplementation(async (path: string) => (path === "/cards/7" ? { card } : {}))
    const { tools } = setup()
    const out = await tools.run("answer_card", { id: 7, text: "yes", confirmed: false })
    expect(out.status).toBe("done")
    expect(api).toHaveBeenCalledWith("/cards/7/answer", expect.anything())
  })

  it("undoing a note deletes that note", async () => {
    api.mockImplementation(async (path: string) => (path === "/cards/7" ? { card } : path.endsWith("/note") ? { eventId: 55 } : {}))
    const { tools, log } = setup()
    await tools.run("add_note", { id: 7, body: "careful" })
    await log[0][1]!()
    expect(api).toHaveBeenLastCalledWith("/cards/7/notes/55", { method: "DELETE" })
  })

  it("reports an error instead of acting when the arguments are wrong", async () => {
    api.mockImplementation(async () => ({ card }))
    const { tools, log, chimes } = setup()
    const out = await tools.run("snooze_card", { id: 7 })
    expect(out.status).toBe("error")
    expect(log).toEqual([])
    expect(chimes).toEqual([])
  })
})

describe("cards that are no longer open", () => {
  it.each([
    ["answer_card", { id: 7, text: "yes" }, "answered"],
    ["decline_card", { id: 7 }, "answered"],
    ["ask_for_more", { id: 7, question: "why?" }, "picked_up"],
  ])("%s refuses and changes nothing", async (tool, args, status) => {
    api.mockImplementation(async () => ({ card: { ...card, status } }))
    const { tools, log, chimes } = setup()
    const out = await tools.run(tool, args)
    expect(out).toEqual({ status: "error", error: `That card is already ${status.replace("_", " ")}.` })
    expect(api).toHaveBeenCalledTimes(1)
    expect(log).toEqual([])
    expect(chimes).toEqual([])
  })
  it("still answers a card that needs info", async () => {
    api.mockImplementation(async () => ({ card: { ...card, status: "needs_info" } }))
    expect((await setup().tools.run("answer_card", { id: 7, text: "yes" })).status).toBe("done")
  })
})

describe("add_feedback", () => {
  const threads = [thread(1, { updatedAt: 10 }), thread(2, { updatedAt: 30 }), thread(3, { updatedAt: 99, status: "closed" }), thread(4, { projectId: "cards", projectName: "Cards", updatedAt: 20 })]
  const mock = () =>
    api.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (path === "/feedback") return threads
      if (path.endsWith("/items") && init?.method === "POST") return { itemId: 91 }
      return {}
    })

  it("goes into the most recent open thread of the project, and never creates a thread", async () => {
    mock()
    const { tools, log, chimes } = setup()
    const out = await tools.run("add_feedback", { body: "Chime is great", project: "Norte" })
    expect(out.status).toBe("done")
    expect(api).toHaveBeenCalledWith("/feedback/2/items", { method: "POST", json: { body: "Chime is great" } })
    expect(api.mock.calls.some(([p, i]) => p === "/feedback" && i?.method === "POST")).toBe(false)
    expect(log[0][0]).toMatchObject({ tool: "add_feedback", threadId: 2, itemId: 91 })
    expect(chimes).toEqual(["feedback"])
    await log[0][1]!()
    expect(api).toHaveBeenLastCalledWith("/feedback/items/91", { method: "DELETE" })
  })

  it("without a project uses the latest open thread", async () => {
    mock()
    const { tools } = setup()
    await tools.run("add_feedback", { body: "x" })
    expect(api).toHaveBeenCalledWith("/feedback/2/items", expect.anything())
  })

  it("matches the project by name", async () => {
    mock()
    const { tools } = setup()
    await tools.run("add_feedback", { body: "x", project: "cards" })
    expect(api).toHaveBeenCalledWith("/feedback/4/items", expect.anything())
  })

  it("refuses a closed thread named by id", async () => {
    mock()
    const out = await setup().tools.run("add_feedback", { body: "x", thread_id: 3 })
    expect(out).toEqual({ status: "error", error: "That feedback thread is closed." })
  })

  it("says so when the project has no open thread", async () => {
    mock()
    const { tools, log } = setup()
    const out = await tools.run("add_feedback", { body: "x", project: "Nowhere" })
    expect(out.status).toBe("error")
    expect(String(out.error)).toMatch(/no open feedback thread/)
    expect(log).toEqual([])
  })
})
