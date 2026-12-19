import { beforeEach, describe, expect, it, vi } from "vitest"

const store = new Map<string, string>()
const fake = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size
  },
}
vi.stubGlobal("localStorage", fake)

const { clearAllDrafts, discardDraft, draftKey, loadDraft, pruneDrafts, saveDraft } = await import("./saved-drafts")
const DAY = 24 * 60 * 60 * 1000

beforeEach(() => store.clear())

describe("saved drafts", () => {
  it("saves and loads text, mode and pick", () => {
    saveDraft("card:1", { text: "hello", picked: "Yes", mode: "ask" })
    expect(loadDraft("card:1")).toMatchObject({ text: "hello", picked: "Yes", mode: "ask" })
    expect(store.has("norte:draft:card:1")).toBe(true)
  })

  it("merges patches and keeps what was not mentioned", () => {
    saveDraft("card:1", { text: "hello" })
    saveDraft("card:1", { picked: "Yes", mode: "reply" })
    expect(loadDraft("card:1")).toMatchObject({ text: "hello", picked: "Yes" })
    expect(loadDraft("card:1")?.mode).toBeUndefined()
  })

  it("removes a draft that has become empty", () => {
    saveDraft("card:1", { text: "hello" })
    saveDraft("card:1", { text: "   " })
    expect(store.size).toBe(0)
    saveDraft("card:2", { picked: "No" })
    saveDraft("card:2", { picked: null })
    expect(store.size).toBe(0)
  })

  it("does not rewrite an unchanged draft (its age stays)", () => {
    saveDraft("t:1", { text: "a" }, 1000)
    saveDraft("t:1", { text: "a" }, 5000)
    expect(loadDraft("t:1", 5000)?.at).toBe(1000)
  })

  it("discards one draft", () => {
    saveDraft("comment:3", { text: "x" })
    discardDraft("comment:3")
    expect(loadDraft("comment:3")).toBeNull()
  })

  it("ignores drafts older than 30 days and prunes them", () => {
    const now = Date.now()
    saveDraft("old", { text: "x" }, now - 31 * DAY)
    saveDraft("new", { text: "y" }, now - 29 * DAY)
    expect(loadDraft("old", now)).toBeNull()
    expect(loadDraft("new", now)?.text).toBe("y")
    store.set("other", "keep")
    pruneDrafts(now)
    expect([...store.keys()].sort()).toEqual(["norte:draft:new", "other"])
  })

  it("survives junk in storage", () => {
    store.set("norte:draft:bad", "{not json")
    expect(loadDraft("bad")).toBeNull()
    pruneDrafts()
    expect(store.has("norte:draft:bad")).toBe(false)
  })

  it("clears every draft and nothing else", () => {
    saveDraft(draftKey.card(1), { text: "a" })
    saveDraft(draftKey.thread(2), { text: "b" })
    store.set("norte-note-outbox", "[]")
    clearAllDrafts()
    expect([...store.keys()]).toEqual(["norte-note-outbox"])
  })

  it("works without storage", () => {
    const broken = () => {
      throw new Error("blocked")
    }
    vi.stubGlobal("localStorage", { getItem: broken, setItem: broken, removeItem: broken, key: broken, get length(): number { return broken() } })
    expect(() => saveDraft("card:1", { text: "a" })).not.toThrow()
    expect(loadDraft("card:1")).toBeNull()
    expect(() => discardDraft("card:1")).not.toThrow()
    expect(() => clearAllDrafts()).not.toThrow()
    expect(() => pruneDrafts()).not.toThrow()
    vi.stubGlobal("localStorage", fake)
  })
})
