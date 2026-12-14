import { describe, expect, it } from "vitest"
import { toggleAll } from "./collapsed"

describe("toggleAll", () => {
  it("folds every group when some are open", () => {
    expect(toggleAll(["a"], ["a", "b", "c"])).toEqual(["a", "b", "c"])
  })
  it("opens every group when all are folded", () => {
    expect(toggleAll(["a", "b", "gone"], ["a", "b"])).toEqual([])
  })
  it("does nothing useful with no groups", () => {
    expect(toggleAll(["a"], [])).toEqual([])
  })
})
