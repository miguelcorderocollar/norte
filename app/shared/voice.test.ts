import { describe, expect, it } from "vitest"
import { ACTION_KIND, countActions, totalCounts, VOICE_TOOLS } from "./voice"

describe("call counts", () => {
  it("maps every write tool to one count", () => {
    for (const t of VOICE_TOOLS.filter((t) => t.write)) expect(ACTION_KIND[t.name]).toBeDefined()
  })
  it("counts actions by kind and ignores reads", () => {
    const c = countActions([{ tool: "answer_card" }, { tool: "answer_card" }, { tool: "snooze_card" }, { tool: "get_card" }, { tool: "add_feedback" }])
    expect(c).toEqual({ answered: 2, more: 0, snoozed: 1, declined: 0, notes: 0, feedback: 1 })
    expect(totalCounts(c)).toBe(4)
  })
})
