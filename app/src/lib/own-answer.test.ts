import { describe, expect, it } from "vitest"
import { answerParts, replyPlaceholder, toggleOwn } from "./own-answer"

const box = { mode: "reply" as const, picked: null, own: false, hasChoices: true, base: "Your answer: type or talk" }

describe("replyPlaceholder", () => {
  it("nudges toward own words when there are choices", () => {
    expect(replyPlaceholder(box)).toBe("Or say it in your own words")
  })
  it("says just 'Your answer' once Other is chosen", () => {
    expect(replyPlaceholder({ ...box, own: true })).toBe("Your answer")
  })
  it("a picked choice makes the text a note", () => {
    expect(replyPlaceholder({ ...box, picked: "Yes" })).toBe('Add a note to "Yes" (optional)')
  })
  it("no choices: the base text; other modes keep theirs", () => {
    expect(replyPlaceholder({ ...box, hasChoices: false })).toBe(box.base)
    expect(replyPlaceholder({ ...box, mode: "ask", base: "What do you need?" })).toBe("What do you need?")
  })
})

describe("answerParts", () => {
  it("a choice alone, text alone, and both", () => {
    expect(answerParts("Yes")).toEqual({ choice: "Yes" })
    expect(answerParts(null, "something else")).toEqual({ text: "something else" })
    expect(answerParts("Yes", "but wait until Monday")).toEqual({ choice: "Yes", text: "but wait until Monday" })
  })
  it("ignores blank text and returns null for nothing", () => {
    expect(answerParts("Yes", "   ")).toEqual({ choice: "Yes" })
    expect(answerParts(null, "  ")).toBeNull()
  })
})

describe("toggleOwn", () => {
  it("turns on and clears the pick; a second tap turns it off", () => {
    expect(toggleOwn(false, "Yes")).toEqual({ own: true, picked: null })
    expect(toggleOwn(true, null)).toEqual({ own: false, picked: null })
  })
})
