import { describe, expect, it } from "vitest"
import { dropShare, parseShare, readShare, stashShare } from "./share"

describe("parseShare", () => {
  it("joins text and url", () => {
    expect(parseShare("?text=hello&url=https://example.com").text).toBe("hello\nhttps://example.com")
  })
  it("does not repeat a link that is already in the text", () => {
    expect(parseShare("?text=" + encodeURIComponent("look https://a.dev/x") + "&url=" + encodeURIComponent("https://a.dev/x")).text).toBe("look https://a.dev/x")
  })
  it("does not repeat identical parts", () => {
    expect(parseShare("?title=Hi&text=Hi").text).toBe("Hi")
  })
  it("keeps title, text and link in order", () => {
    expect(parseShare("?title=Page&text=Note&url=https://a.dev").text).toBe("Page\nNote\nhttps://a.dev")
  })
  it("is empty when nothing is shared, and flags images", () => {
    expect(parseShare("")).toEqual({ text: "", image: false })
    expect(parseShare("?image=1").image).toBe(true)
  })
})

/** A Storage stand-in: tests run in Node, without a browser. */
function memory() {
  const m = new Map<string, string>()
  return {
    m,
    get length() {
      return m.size
    },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
  }
}

describe("a share waits on the device during sign-in (#148)", () => {
  const long = "word ".repeat(4000).trim() + " https://example.com/article"

  it("keeps 20,000 characters out of the callback URL and gets them all back", () => {
    expect(long.length).toBeGreaterThan(20_000)
    const search = `?title=${encodeURIComponent("An article")}&text=${encodeURIComponent(long)}`
    const store = memory()
    const back = stashShare(search, store)!
    expect(back).toMatch(/^\/share\?s=[a-z0-9]{12}$/)
    expect(back.length).toBeLessThan(2000)
    // What the sign-in callback URL carries, after Better Auth puts it in a magic link or GitHub's state.
    expect(`https://norte.example.com/api/auth/magic-link/verify?token=${"t".repeat(32)}&callbackURL=${encodeURIComponent(back)}`.length).toBeLessThan(2000)
    expect(readShare(back.slice("/share".length), store).text).toBe(`An article\n${long}`)
  })

  it("asking twice keeps one id, so the GitHub way and the email way both find it", () => {
    const store = memory()
    const a = stashShare("?text=one", store)
    expect(stashShare("?text=one", store)).toBe(a)
    const b = stashShare("?text=two", store)
    expect(b).not.toBe(a)
    expect(store.m.size).toBe(1)
    expect(readShare(a!.slice(6), store).text).toBe("")
  })

  it("forgets the text once shown, and after an hour", () => {
    const store = memory()
    const back = stashShare("?text=hello", store, 1_000)!.slice(6)
    expect(readShare(back, store, 1_000 + 59 * 60_000).text).toBe("hello")
    expect(readShare(back, store, 1_000 + 61 * 60_000).text).toBe("")
    dropShare(back, store)
    expect(store.m.size).toBe(0)
  })

  it("treats what's stored as text only, and ignores bad ids and broken entries", () => {
    const store = memory()
    store.setItem("norte.share.abcdefgh1234", "not json")
    expect(readShare("?s=abcdefgh1234", store)).toEqual({ text: "", image: false })
    store.setItem("norte.share.abcdefgh1234", JSON.stringify({ search: { evil: true }, at: Date.now() }))
    expect(readShare("?s=abcdefgh1234", store).text).toBe("")
    store.setItem("norte.share.abcdefgh1234", JSON.stringify({ search: "?text=<img src=x onerror=alert(1)>", at: Date.now() }))
    expect(readShare("?s=abcdefgh1234", store).text).toBe("<img src=x onerror=alert(1)>")
    expect(readShare("?s=../../x", store).text).toBe("")
    expect(readShare("?s=abcdefgh1234", null).text).toBe("")
  })

  it("without storage, says so instead of making a path", () => {
    expect(stashShare("?text=x", null)).toBeNull()
    const broken = { ...memory(), setItem: () => { throw new Error("quota") } }
    expect(stashShare("?text=x", broken)).toBeNull()
  })

  it("a plain share link still reads from the URL", () => {
    expect(readShare("?text=hi", memory()).text).toBe("hi")
  })
})

describe("parseShare source (#157)", () => {
  it("keeps the page URL and title as fields, apart from the text", () => {
    const s = parseShare("?title=A%20post&text=Nice&url=" + encodeURIComponent("https://a.dev/p?utm_source=x#h"))
    expect(s).toMatchObject({ url: "https://a.dev/p", title: "A post", text: "A post\nNice\nhttps://a.dev/p?utm_source=x#h" })
  })
  it("finds the link in the text when there is no url param", () => {
    expect(parseShare("?text=" + encodeURIComponent("look https://a.dev/x")).url).toBe("https://a.dev/x")
  })
  it("has no source for plain text", () => {
    expect(parseShare("?text=hello").url).toBeUndefined()
  })
})
