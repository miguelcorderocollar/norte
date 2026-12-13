import { describe, expect, it } from "vitest"
import { DEFAULT_SETTINGS } from "@shared/model"
import { cardLimit, overLimit } from "./budget"

describe("card limit", () => {
  it("has no limit by default", () => {
    expect(cardLimit(null, DEFAULT_SETTINGS.projectBudget)).toBeNull()
    expect(overLimit(50, null, DEFAULT_SETTINGS.projectBudget)).toBe(false)
  })
  it("keeps an optional limit, project first", () => {
    expect(overLimit(5, null, 5)).toBe(true)
    expect(overLimit(5, 8, 5)).toBe(false)
    expect(overLimit(8, 8, 0)).toBe(true)
    expect(overLimit(8, 0, 5)).toBe(false)
  })
  it("never blocks a blocking card", () => {
    expect(overLimit(9, 3, 3, true)).toBe(false)
  })
})
