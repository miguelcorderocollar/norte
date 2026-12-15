import { describe, expect, it } from "vitest"
import { swipeOffset, swipeTarget } from "./viewer-swipe"

describe("swipeTarget", () => {
  it("goes next on a left swipe and previous on a right swipe", () => {
    expect(swipeTarget(1, 4, -120)).toBe(2)
    expect(swipeTarget(1, 4, 120)).toBe(0)
  })
  it("stays put for a short drag", () => {
    expect(swipeTarget(1, 4, -30)).toBe(1)
  })
  it("stops at both ends", () => {
    expect(swipeTarget(0, 4, 200)).toBe(0)
    expect(swipeTarget(3, 4, -200)).toBe(3)
  })
  it("never moves with one image", () => {
    expect(swipeTarget(0, 1, -200)).toBe(0)
  })
})

describe("swipeOffset", () => {
  it("follows the finger when there is a neighbour", () => {
    expect(swipeOffset(1, 4, -90)).toBe(-90)
  })
  it("resists at the ends", () => {
    expect(swipeOffset(0, 4, 90)).toBe(30)
    expect(swipeOffset(3, 4, -90)).toBe(-30)
  })
})
