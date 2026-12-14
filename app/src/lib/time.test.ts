import { describe, expect, it } from "vitest"
import { agoShort, snoozeOptions, snoozeQuick } from "./time"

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

describe("agoShort", () => {
  const now = Date.UTC(2026, 11, 14, 12)
  const min = 60_000
  const day = 24 * 60 * min
  it("gives one compact figure", () => {
    const cases: [number, string][] = [
      [20_000, "now"],
      [12 * min, "12m"],
      [2 * 60 * min + 59 * min, "2h"],
      [day, "1d"],
      [13 * day, "13d"],
      [21 * day, "3w"],
      [90 * day, "3mo"],
      [800 * day, "2y"],
    ]
    for (const [gone, text] of cases) expect(agoShort(now - gone, now)).toBe(text)
  })
})
