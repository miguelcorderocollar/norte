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

const {
  allowDraft,
  discardDraft,
  loadDraft,
  pruneDrafts,
  saveDraft,
  setDraftOwner,
} = await import("./saved-drafts")
const DAY = 24 * 60 * 60 * 1000

beforeEach(() => {
  store.clear()
  setDraftOwner("a@example.com")
})

describe("saved drafts", () => {
  it("saves and loads text, mode and pick", () => {
    saveDraft("card:1", { text: "hello", picked: "Yes", mode: "ask" })
    expect(loadDraft("card:1")).toMatchObject({
      text: "hello",
      picked: "Yes",
      mode: "ask",
    })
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

  it("does not save a discarded draft again until it is edited", () => {
    saveDraft("card:1", { text: "hello" })
    discardDraft("card:1")
    saveDraft("card:1", { text: "hello" }) // a form closing writes its text back
    expect(loadDraft("card:1")).toBeNull()
    allowDraft("card:1")
    saveDraft("card:1", { text: "hello again" })
    expect(loadDraft("card:1")?.text).toBe("hello again")
  })

  it("drops another person's drafts", () => {
    saveDraft("card:1", { text: "mine" })
    setDraftOwner("b@example.com")
    expect(loadDraft("card:1")).toBeNull()
    saveDraft("card:1", { text: "theirs" })
    expect(loadDraft("card:1")?.text).toBe("theirs")
  })

  it("works without storage", async () => {
    vi.resetModules()
    const m = await import("./saved-drafts")
    m.setDraftOwner("a@example.com")
    const broken = () => {
      throw new Error("blocked")
    }
    vi.stubGlobal("localStorage", {
      getItem: broken,
      setItem: broken,
      removeItem: broken,
      key: broken,
      get length(): number {
        return broken()
      },
    })
    expect(() => m.saveDraft("card:1", { text: "a" })).not.toThrow()
    expect(m.loadDraft("card:1")).toBeNull()
    expect(() => m.discardDraft("card:1")).not.toThrow()
    expect(() => m.clearAllDrafts()).not.toThrow()
    expect(() => m.pruneDrafts()).not.toThrow()
    vi.stubGlobal("localStorage", fake)
  })

  it("clears every draft, and nothing is saved again after sign-out", async () => {
    vi.resetModules()
    const m = await import("./saved-drafts")
    m.setDraftOwner("a@example.com")
    m.saveDraft(m.draftKey.card(1), { text: "a" })
    m.saveDraft(m.draftKey.thread(2), { text: "b" })
    store.set("norte-note-outbox", "[]")
    m.clearAllDrafts()
    expect([...store.keys()]).toEqual(["norte-note-outbox"])
    m.saveDraft(m.draftKey.card(1), { text: "written back by a closing form" })
    expect([...store.keys()]).toEqual(["norte-note-outbox"])
  })
})
