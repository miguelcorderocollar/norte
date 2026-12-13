import { describe, expect, it } from "vitest"
import { snoozeQuick } from "./time"

const nextWeek = (d: Date) => new Date(snoozeQuick(d).find((o) => o.label === "Next week")!.until)

describe("snoozeQuick next week", () => {
  it("on Sunday goes to the Monday 8 days out", () => {
    const sun = new Date(2026, 11, 13, 10) // Sun 13 Dec 2026
    expect(sun.getDay()).toBe(0)
    const m = nextWeek(sun)
    expect([m.getDay(), m.getDate(), m.getHours()]).toEqual([1, 21, 9])
  })
  it("on other days goes to the coming Monday", () => {
    const mon = nextWeek(new Date(2026, 11, 14, 10)) // Monday -> next Monday
    expect(mon.getDate()).toBe(21)
    const fri = nextWeek(new Date(2026, 11, 18, 10))
    expect(fri.getDate()).toBe(21)
  })
})
