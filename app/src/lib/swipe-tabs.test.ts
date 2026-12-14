import { describe, expect, it } from "vitest"
import { swipeStep, swipeTarget } from "./swipe-tabs"

describe("swipeStep", () => {
  it("swipe left is next, right is previous", () => {
    expect(swipeStep(-120, 10)).toBe(1)
    expect(swipeStep(120, -10)).toBe(-1)
  })
  it("ignores short and mostly vertical moves", () => {
    expect(swipeStep(-30, 0)).toBe(0)
    expect(swipeStep(-100, 90)).toBe(0)
    expect(swipeStep(0, 200)).toBe(0)
  })
})

describe("swipeTarget", () => {
  const tabs = ["waiting", "tasks", "answered"] as const
  it("moves along the tabs and stops at the ends", () => {
    expect(swipeTarget(tabs, "waiting", 1)).toBe("tasks")
    expect(swipeTarget(tabs, "tasks", -1)).toBe("waiting")
    expect(swipeTarget(tabs, "waiting", -1)).toBeNull()
    expect(swipeTarget(tabs, "answered", 1)).toBeNull()
  })
})
