import { describe, expect, it } from "vitest"
import { actorWarning, ambiguousChoices, taskChoicesWarning } from "./choices"

describe("actorWarning", () => {
  it("flags choices that start with I, I'll or You", () => {
    expect(ambiguousChoices(["I'll merge it on GitHub", "You merge it", "I merge", "Not yet"])).toEqual(["I'll merge it on GitHub", "You merge it", "I merge"])
    expect(actorWarning(["I'll merge it", "Not yet"])).toContain("doesn't say who acts")
  })
  it("accepts choices that name the actor", () => {
    expect(actorWarning(["Miguel merges", "Agent merges", "Not yet"])).toBe("")
    expect(actorWarning(["Issue first", "Item two", "Ignore it"])).toBe("")
    expect(actorWarning(undefined)).toBe("")
  })
})

describe("taskChoicesWarning", () => {
  it("warns when a task comes with choices", () => {
    expect(taskChoicesWarning("task", ["A", "B"])).toContain("choices you sent were ignored")
  })
  it("stays quiet otherwise", () => {
    expect(taskChoicesWarning("task", undefined)).toBe("")
    expect(taskChoicesWarning("task", [])).toBe("")
    expect(taskChoicesWarning("question", ["A"])).toBe("")
  })
})
