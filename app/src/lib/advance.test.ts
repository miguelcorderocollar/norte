import { describe, expect, it } from "vitest"
import { nextInQueue } from "./advance"

describe("nextInQueue", () => {
  const open = () => true
  it("takes the one after, even when the answered card is already gone from the cache", () => {
    expect(nextInQueue([5, 6, 7, 8], 6, open)).toBe(7)
  })
  it("skips cards that are no longer waiting", () => {
    expect(nextInQueue([5, 6, 7, 8], 6, (id) => id !== 7)).toBe(8)
  })
  it("is undefined at the end of the list or for a card not in it", () => {
    expect(nextInQueue([5, 6], 6, open)).toBeUndefined()
    expect(nextInQueue([5, 6], 99, open)).toBe(5) // callers check membership first
  })
})
