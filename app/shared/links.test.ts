import { describe, expect, it } from "vitest"
import { linkLabel, mergeLinks, normalizeLink, normalizeLinks, parseLink } from "./links"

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
