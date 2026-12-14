import { describe, expect, it } from "vitest"
import { parseShare } from "./share"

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
