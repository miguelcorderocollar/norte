import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/components/ui/toast", () => ({ toast: { add: vi.fn(), update: vi.fn(), close: vi.fn() } }))

const store = new Map<string, string>()
const listeners: (() => void)[] = []
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) })
vi.stubGlobal("window", { addEventListener: (_: string, cb: () => void) => listeners.push(cb), removeEventListener() {}, localStorage })
vi.stubGlobal("navigator", { onLine: true })
vi.stubGlobal("document", { hidden: false, addEventListener() {} })

const { FEEDBACK_SENDS, ApiError } = await import("./api")
const { flushNotes, queueNote, waitingNotes } = await import("./note-outbox")
const { toast } = await import("@/components/ui/toast")
const { onlineManager } = await import("@tanstack/react-query")

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status })
let calls: [string, unknown][] = []
const fetchWith = (fn: (url: string, body: unknown) => Response) =>
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push([url, body])
    return fn(url, body)
  })

beforeEach(() => {
  store.clear()
  calls = []
  onlineManager.setOnline(true)
  vi.mocked(toast.add).mockClear()
})

describe("sends about a note added offline", () => {
  it("use the real id once the note itself was sent, and carry the request id", async () => {
    fetchWith((url) => (url.endsWith("/items") ? reply(200, { itemId: 77 }) : reply(200)))
    await FEEDBACK_SENDS["addItem"]({ threadId: 5, body: "hi", clientId: "a", tempId: -9 })
    await FEEDBACK_SENDS["comment"]({ itemId: -9, body: "c", clientId: "b" })
    await FEEDBACK_SENDS["updateItem"]({ id: -9, status: "addressed" })
    expect(calls.map(([u]) => u)).toEqual(["/api/feedback/5/items", "/api/feedback/items/77/comments", "/api/feedback/items/77"])
    expect(calls[0][1]).toEqual({ body: "hi", clientId: "a" })
    expect(calls[1][1]).toEqual({ body: "c", clientId: "b" })
  })
  it("refuse (404, nothing sent) when that note was never sent", async () => {
    fetchWith(() => reply(200))
    await expect(FEEDBACK_SENDS["comment"]({ itemId: -123, body: "c" })).rejects.toMatchObject({ status: 404 })
    expect(calls).toEqual([])
  })
})

describe("quick note outbox", () => {
  const queue = () => {
    queueNote({ clientId: "n1", body: "first" })
    queueNote({ clientId: "n2", body: "second" })
  }
  it("keeps notes on 401, 429 and 5xx and stops, so nothing is lost", async () => {
    for (const status of [401, 408, 429, 500, 503]) {
      queue()
      fetchWith(() => reply(status, { error: "nope" }))
      await flushNotes()
      expect(waitingNotes(), `status ${status}`).toBe(2)
      expect(calls).toHaveLength(1)
      calls = []
      store.clear()
    }
  })
  it("keeps notes when the request never reached the server", async () => {
    queue()
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch")
    })
    await flushNotes()
    expect(waitingNotes()).toBe(2)
  })
  it("drops a refused note (400, 404) with its text in the toast, and sends the rest once", async () => {
    queue()
    fetchWith((_u, b) => ((b as { clientId: string }).clientId === "n1" ? reply(400, { error: "Nothing to file" }) : reply(200, { itemId: 1 })))
    await flushNotes()
    expect(waitingNotes()).toBe(0)
    expect(calls.map(([, b]) => (b as { clientId: string }).clientId)).toEqual(["n1", "n2"])
    expect(vi.mocked(toast.add).mock.calls[0][0].description).toContain("first")
    expect(ApiError).toBeDefined()
  })
})
