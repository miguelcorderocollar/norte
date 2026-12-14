import { describe, expect, it } from "vitest"
import { resolveKey, stepTab } from "./keymap"

const shell = { "?": 1, n: 1, "g h": 1, "g c": 1, "g s": 1 }
const cards = { j: 1, s: 1, Enter: 1, ArrowDown: 1 }

describe("resolveKey", () => {
  it("runs a single key, whatever the case", () => {
    expect(resolveKey("j", null, [shell, cards])).toEqual({ run: ["j", "j"] })
    expect(resolveKey("J", null, [shell, cards])).toEqual({ run: ["J", "j"] })
    expect(resolveKey("Enter", null, [cards])).toEqual({ run: ["Enter", "enter"] })
  })
  it("waits after the first key of a sequence", () => {
    expect(resolveKey("g", null, [shell, cards])).toEqual({ wait: "g" })
  })
  it("finishes a sequence, and never runs the plain key instead", () => {
    expect(resolveKey("s", "g", [shell, cards])).toEqual({ run: ["g s"] })
    expect(resolveKey("j", "g", [shell, cards])).toBeNull()
  })
  it("ignores keys nobody asked for", () => {
    expect(resolveKey("q", null, [shell, cards])).toBeNull()
    expect(resolveKey("g", null, [cards])).toBeNull()
    expect(resolveKey("Shift", null, [shell])).toBeNull()
  })
})

describe("stepTab", () => {
  const tabs = ["waiting", "tasks", "done"] as const
  it("steps and stops at the ends", () => {
    expect(stepTab(tabs, "waiting", 1)).toBe("tasks")
    expect(stepTab(tabs, "done", 1)).toBe("done")
    expect(stepTab(tabs, "waiting", -1)).toBe("waiting")
  })
})
