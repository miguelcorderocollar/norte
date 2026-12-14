import { describe, expect, it } from "vitest"
import { fullAt, SHORT, swipeLevel, swipeOutcome, type SwipeAction } from "./swipe-row"

const icon = [] as unknown as SwipeAction["icon"]
const noop = () => {}
const snooze: SwipeAction = { icon, label: "Snooze", onRelease: noop, onFull: noop }
const pick: SwipeAction = { icon, label: "Go with", onFull: noop }
const open: SwipeAction = { icon, label: "Open", onRelease: noop }
const W = 358

describe("swipeOutcome", () => {
  it("does nothing on a side with no action, or a short pull", () => {
    expect(swipeOutcome(undefined, 300, W)).toBe("none")
    expect(swipeOutcome(snooze, SHORT - 1, W)).toBe("none")
  })
  it("snooze: a short release opens the menu, a full swipe snoozes", () => {
    expect(swipeOutcome(snooze, SHORT, W)).toBe("release")
    expect(swipeOutcome(snooze, fullAt(W) - 1, W)).toBe("release")
    expect(swipeOutcome(snooze, fullAt(W), W)).toBe("full")
  })
  it("snooze: a flick stays a short release", () => {
    expect(swipeOutcome(snooze, 100, W, 2)).toBe("release")
  })
  it("the pick: only a full swipe or a real flick answers", () => {
    expect(swipeOutcome(pick, 120, W)).toBe("none")
    expect(swipeOutcome(pick, fullAt(W), W)).toBe("full")
    expect(swipeOutcome(pick, 120, W, 1)).toBe("full")
    expect(swipeOutcome(pick, 100, W, 1)).toBe("none")
    expect(swipeOutcome(pick, 60, W, 1)).toBe("none")
  })
  it("no pick: past the short point opens the card, however far", () => {
    expect(swipeOutcome(open, SHORT, W)).toBe("release")
    expect(swipeOutcome(open, 340, W)).toBe("release")
  })
})

describe("swipeLevel holds a level near its threshold", () => {
  const W = 358
  const pick = { icon, label: "Go", onFull: () => {} }
  const snooze = { icon, label: "Snooze", onRelease: () => {}, onFull: () => {} }
  it("keeps full until the finger comes back past the slack", () => {
    const at = fullAt(W)
    expect(swipeLevel(pick, at - 1, W)).toBe("none")
    expect(swipeLevel(pick, at - 1, W, "full")).toBe("full")
    expect(swipeLevel(pick, at - 30, W, "full")).toBe("none")
    expect(swipeOutcome(pick, at - 1, W, 0, "full")).toBe("full")
  })
  it("keeps the short action the same way", () => {
    expect(swipeLevel(snooze, SHORT - 1, W)).toBe("none")
    expect(swipeLevel(snooze, SHORT - 1, W, "release")).toBe("release")
    expect(swipeLevel(snooze, fullAt(W) - 1, W, "full")).toBe("full")
    expect(swipeLevel(snooze, SHORT - 1, W, "full")).toBe("release")
  })
})
