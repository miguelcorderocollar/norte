import { describe, expect, it } from "vitest"
import { linkIdentity, linkLabel, mergeLinks, normalizeLink, linkTone, linkChipLabel, linkChipTitle, normalizeLinks, parseLink, readLinks } from "./links"

describe("parseLink", () => {
  it("GitHub issue", () => {
    expect(parseLink("https://github.com/miguelcorderocollar/norte/issues/12")).toEqual({
      provider: "github",
      kind: "issue",
      key: "norte#12",
      url: "https://github.com/miguelcorderocollar/norte/issues/12",
    })
  })
  it("GitHub PR, ignoring a trailing path and query", () => {
    const l = parseLink("https://github.com/o/norte/pull/17/files?diff=split")!
    expect(l).toMatchObject({ provider: "github", kind: "pr", key: "norte#17" })
  })
  it("GitHub commit, key uses the short sha", () => {
    const l = parseLink("https://github.com/o/norte/commit/8db61dc38f766bb694809fae9e57f4428178cbdf")!
    expect(l).toMatchObject({ provider: "github", kind: "commit", key: "norte@8db61dc" })
  })
  it("GitHub repo page is kind other", () => {
    expect(parseLink("https://github.com/o/norte")).toMatchObject({ provider: "github", kind: "other", key: "o/norte" })
  })
  it("Linear issue", () => {
    expect(parseLink("https://linear.app/acme/issue/eng-42/fix-the-thing")).toMatchObject({ provider: "linear", kind: "issue", key: "ENG-42" })
  })
  it("unknown URL", () => {
    expect(parseLink("https://example.com/docs/page")).toEqual({ provider: "url", kind: "other", url: "https://example.com/docs/page" })
  })
  it("rejects non-web input", () => {
    expect(parseLink("not a url")).toBeNull()
    expect(parseLink("javascript:alert(1)")).toBeNull()
  })
})

describe("normalizeLink", () => {
  it("accepts the old { label, url } shape", () => {
    expect(normalizeLink({ label: "Repo", url: "https://github.com/o/norte/pull/3" })).toMatchObject({ kind: "pr", key: "norte#3", title: "Repo" })
  })
  it("keeps title and state, drops invalid state", () => {
    expect(normalizeLink({ url: "https://github.com/o/r/pull/1", title: "Add x", state: "merged" })).toMatchObject({ title: "Add x", state: "merged" })
    expect(normalizeLink({ url: "https://github.com/o/r/pull/1", state: "bogus" })?.state).toBeUndefined()
  })
  it("uses a given key for unknown providers", () => {
    expect(normalizeLink({ url: "https://jira.example.com/browse/X-1", key: "X-1" })).toMatchObject({ provider: "url", key: "X-1" })
  })
  it("normalizeLinks skips junk", () => {
    expect(normalizeLinks(["https://example.com", 5, null, { url: "nope" }])).toHaveLength(1)
    expect(normalizeLinks(undefined)).toEqual([])
  })
})

describe("mergeLinks and linkLabel", () => {
  it("does not duplicate the same URL; newer state wins", () => {
    const a = parseLink("https://github.com/o/r/pull/1")!
    const merged = mergeLinks([a], [{ ...a, state: "merged" }, parseLink("https://example.com")!])
    expect(merged).toHaveLength(2)
    expect(merged[0].state).toBe("merged")
  })
  it("labels by key, then title, then host", () => {
    expect(linkLabel(parseLink("https://github.com/o/r/issues/5")!)).toBe("r#5")
    expect(linkLabel({ provider: "url", kind: "other", url: "https://example.com/a", title: "Doc" })).toBe("Doc")
    expect(linkLabel(parseLink("https://www.example.com/a")!)).toBe("example.com")
  })
})

describe("dedupe by target", () => {
  const pr = (u: string) => parseLink(u)!
  it("one PR written five ways is one link", () => {
    const urls = [
      "https://github.com/o/r/pull/5",
      "https://github.com/o/r/pull/5/",
      "https://github.com/o/r/pull/5?x=1",
      "https://github.com/o/r/pull/5/files?x=1#diff",
      "https://github.com/o/r/pull/5#issuecomment-1",
    ]
    const merged = mergeLinks([], urls.map(pr))
    expect(merged).toHaveLength(1)
    expect(merged[0].url).toBe(urls[0])
    expect(mergeLinks([pr(urls[0])], urls.slice(1).map(pr))).toHaveLength(1)
  })
  it("a Linear key with or without a slug, any case", () => {
    expect(mergeLinks([], [pr("https://linear.app/a/issue/ENG-42"), pr("https://linear.app/a/issue/eng-42/slug")])).toHaveLength(1)
  })
  it("same number in two repos stays apart", () => {
    expect(mergeLinks([], [pr("https://github.com/a/api/pull/5"), pr("https://github.com/b/api/pull/5")])).toHaveLength(2)
    expect(linkIdentity(pr("https://github.com/a/api/pull/5"))).not.toBe(linkIdentity(pr("https://github.com/b/api/pull/5")))
  })
  it("other URLs: trailing slash, hash and tracking query don't matter, real query does", () => {
    const m = mergeLinks([], [pr("https://example.com/doc"), pr("https://example.com/doc/?utm_source=x#top"), pr("https://example.com/doc?id=2")])
    expect(m).toHaveLength(2)
  })
  it("issue and PR with the same number are different", () => {
    expect(mergeLinks([], [pr("https://github.com/o/r/issues/5"), pr("https://github.com/o/r/pull/5")])).toHaveLength(2)
  })
})

describe("merging fields on re-link", () => {
  it("keeps key, title and state the new link doesn't send", () => {
    const old = normalizeLink({ url: "https://jira.example.com/browse/X-1", key: "PROJ-7", title: "Fix it", state: "open" })!
    const [m] = mergeLinks([old], [normalizeLink({ url: "https://jira.example.com/browse/X-1" })!])
    expect(m).toMatchObject({ key: "PROJ-7", title: "Fix it", state: "open" })
    expect(Object.keys(normalizeLink({ url: "https://example.com" })!)).not.toContain("key")
  })
  it("the new state wins; a generic re-link doesn't flatten a specific kind", () => {
    const old = normalizeLink({ url: "https://jira.example.com/browse/X-1", kind: "issue", state: "open" })!
    const [m] = mergeLinks([old], [normalizeLink({ url: "https://jira.example.com/browse/X-1", state: "closed" })!])
    expect(m).toMatchObject({ state: "closed", kind: "issue" })
  })
})

describe("old rows with a bad URL", () => {
  it("are kept as plain, flagged links, not dropped", () => {
    const rows = readLinks([{ label: "Old", url: "not a url" }, "ftp://x.test/a", { url: "https://example.com" }, 5, null])
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({ provider: "url", invalid: true, url: "not a url", title: "Old" })
    expect(rows[1]).toMatchObject({ invalid: true, url: "ftp://x.test/a" })
    expect(rows[2].invalid).toBeUndefined()
  })
  it("survive a merge, and agents still can't add them", () => {
    const rows = readLinks([{ url: "javascript:alert(1)" }])
    const merged = mergeLinks(rows, normalizeLinks(["https://example.com", "javascript:alert(1)"]))
    expect(merged).toHaveLength(2)
    expect(merged[0].invalid).toBe(true)
  })
})

describe("odd GitHub URLs", () => {
  it(".patch and .diff are the PR", () => {
    expect(parseLink("https://github.com/o/r/pull/5.patch")).toMatchObject({ provider: "github", kind: "pr", key: "r#5" })
    expect(parseLink("https://github.com/o/r/pull/5.diff")).toMatchObject({ kind: "pr", key: "r#5" })
  })
  it("a broken id falls back to a plain URL, not the repo", () => {
    expect(parseLink("https://github.com/o/r/issues/abc")).toEqual({ provider: "url", kind: "other", url: "https://github.com/o/r/issues/abc" })
  })
  it("repo sub-pages still read as the repo", () => {
    expect(parseLink("https://github.com/o/r/actions")).toMatchObject({ kind: "other", key: "o/r" })
  })
})

describe("follow-ups (#35)", () => {
  it("`/pull/` with no id is a plain URL, not the repo", () => {
    expect(parseLink("https://github.com/o/r/pull/")?.provider).toBe("url")
    expect(parseLink("https://github.com/o/r/issues")?.provider).toBe("url")
  })
  it("identity keeps the port and ignores query order", () => {
    const id = (u: string) => linkIdentity(parseLink(u)!)
    expect(id("http://localhost:3000/a")).not.toBe(id("http://localhost:5173/a"))
    expect(id("https://x.test/a?b=1&c=2")).toBe(id("https://x.test/a?c=2&b=1"))
    expect(id("https://x.test/a?utm_source=z")).toBe(id("https://x.test/a"))
  })
  it("two repos with the same number stay apart; the same repo in other case is one", () => {
    const id = (u: string) => linkIdentity(parseLink(u)!)
    expect(id("https://github.com/a/norte/pull/1")).not.toBe(id("https://github.com/b/norte/pull/1"))
    expect(id("https://github.com/A/Norte/pull/1")).toBe(id("https://github.com/a/norte/pull/1/files"))
  })
})

describe("link state", () => {
  it("accepts draft and keeps it", () => {
    expect(normalizeLink({ url: "https://github.com/o/r/pull/1", state: "draft" })?.state).toBe("draft")
  })
  it("linkTone: no state is neutral; merged and draft only mean something on a PR", () => {
    expect(linkTone({ kind: "pr" })).toBeUndefined()
    expect(linkTone({ kind: "pr", state: "draft" })).toBe("draft")
    expect(linkTone({ kind: "pr", state: "merged" })).toBe("merged")
    expect(linkTone({ kind: "issue", state: "merged" })).toBe("closed")
    expect(linkTone({ kind: "issue", state: "draft" })).toBe("open")
    expect(linkTone({ kind: "issue", state: "closed" })).toBe("closed")
  })
})

describe("chip text", () => {
  it("drops the repo name and keeps other providers' keys", () => {
    expect(linkChipLabel(parseLink("https://github.com/o/norte/pull/12")!)).toBe("#12")
    expect(linkChipLabel(parseLink("https://github.com/o/norte/commit/1a2b3c4d5e")!)).toBe("1a2b3c4")
    expect(linkChipLabel(parseLink("https://linear.app/a/issue/eng-42/x")!)).toBe("ENG-42")
    expect(linkChipLabel(parseLink("https://example.com/x")!)).toBe("example.com")
  })
  it("keeps the state in the hover text", () => {
    expect(linkChipTitle({ ...parseLink("https://github.com/o/norte/pull/12")!, state: "draft" })).toContain("draft")
  })
})
