import { describe, expect, it } from "vitest"
import { snoozeOptions, snoozeQuick } from "./time"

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

describe("snoozeOptions", () => {
  it("offers Later today in the afternoon, then Tomorrow and Next week", () => {
    const o = snoozeOptions(new Date(2026, 11, 14, 10, 0))
    expect(o.map((x) => x.label)).toEqual(["Later today", "Tomorrow", "Next week"])
    expect(o[0].until).toBe(new Date(2026, 11, 14, 13, 0).getTime())
  })
  it("leaves out Later today when +3h is tomorrow", () => {
    expect(snoozeOptions(new Date(2026, 11, 14, 22, 0)).map((x) => x.label)).toEqual(["Tomorrow", "Next week"])
  })
})
