import { describe, expect, it } from "vitest"
import { entryFor, returnAfterSignIn } from "./entry"

const at = (pathname: string, search = "", more: { signedIn?: boolean; standalone?: boolean } = {}) =>
  entryFor({ pathname, search, signedIn: false, ...more })

describe("entryFor", () => {
  it("shows the promo page on / when signed out", () => {
    expect(at("/")).toBe("promo")
  })
  it("shows the app on / when signed in", () => {
    expect(at("/", "", { signedIn: true })).toBe("app")
  })
  it("shows the promo page on /about either way", () => {
    expect(at("/about")).toBe("promo")
    expect(at("/about", "", { signedIn: true })).toBe("promo")
  })
  it("shows the privacy page on /privacy either way", () => {
    expect(at("/privacy")).toBe("privacy")
    expect(at("/privacy", "", { signedIn: true })).toBe("privacy")
    expect(at("/privacy", "", { standalone: true })).toBe("privacy")
  })
  it("keeps sign-in on / for an OAuth request, an invite and a failed sign-in", () => {
    expect(at("/", "?client_id=abc&sig=xyz&scope=cards")).toBe("signin")
    expect(at("/", "?email=someone%40example.com")).toBe("signin")
    expect(at("/", "?error=unable_to_create_user")).toBe("signin")
  })
  it("sends a signed-out deep link to sign-in, not the promo page", () => {
    for (const path of ["/cards/12", "/notes/3", "/share", "/oauth/consent", "/settings", "/signin"]) expect(at(path)).toBe("signin")
  })
  it("skips the promo page in the installed app", () => {
    expect(at("/", "", { standalone: true })).toBe("signin")
  })
})

describe("returnAfterSignIn", () => {
  const back = (pathname: string, search = "", hash = "") => returnAfterSignIn({ pathname, search, hash })
  it("never returns to a path that reads as another site", () => {
    expect(back("//evil.example/x")).toBe("/")
    expect(back("/\\evil.example/x")).toBe("/")
    expect(back("evil")).toBe("/")
  })
  it("returns a deep link to itself, with its query and hash", () => {
    expect(back("/cards/12")).toBe("/cards/12")
    expect(back("/notes/3", "?tag=bug", "#item-7")).toBe("/notes/3?tag=bug#item-7")
  })
  it("lands on Home from /, /signin, /about and /privacy, dropping an invite or an error", () => {
    expect(back("/privacy")).toBe("/")
    expect(back("/", "?email=someone%40example.com")).toBe("/")
    expect(back("/signin", "?error=FORBIDDEN")).toBe("/")
    expect(back("/about")).toBe("/")
  })
  it("drops a query too long to carry", () => {
    expect(back("/cards", `?q=${"x".repeat(2000)}`)).toBe("/cards")
  })
})
