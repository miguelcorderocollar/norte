import { describe, expect, it } from "vitest"
import { entryFor } from "./entry"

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
