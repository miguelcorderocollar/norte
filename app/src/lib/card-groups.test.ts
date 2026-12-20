import { describe, expect, it } from "vitest"
import type { Card } from "@shared/model"
import { groupCards, resolveGroup } from "./card-groups"

const card = (id: number, priority: Card["priority"], projectId = "p1") => ({ id, priority, projectId }) as Card

describe("resolveGroup", () => {
  it("groups Waiting and Tasks by priority by default", () => {
    expect(resolveGroup(null, "waiting", null)).toBe("priority")
    expect(resolveGroup(null, "tasks", null)).toBe("priority")
  })
  it("groups the other tabs by project by default", () => {
    expect(resolveGroup(null, "done", null)).toBe("project")
    expect(resolveGroup(null, "all", null)).toBe("project")
  })
  it("keeps the last pick on this device", () => {
    expect(resolveGroup(null, "waiting", "project")).toBe("project")
    expect(resolveGroup(null, "done", "priority")).toBe("priority")
  })
  it("lets the address win", () => {
    expect(resolveGroup("project", "waiting", "priority")).toBe("project")
    expect(resolveGroup("priority", "done", null)).toBe("priority")
    expect(resolveGroup("nonsense", "waiting", null)).toBe("priority")
  })
})

describe("groupCards", () => {
  it("orders priority groups High, Normal, Low and skips empty ones", () => {
    const groups = groupCards([card(1, "low"), card(2, "normal"), card(3, "high"), card(4, "low")], "priority")
    expect(groups.map((g) => g.key)).toEqual(["high", "normal", "low"])
    expect(groups[2].cards.map((c) => c.id)).toEqual([1, 4])
    expect(groupCards([card(1, "low"), card(2, "high")], "priority").map((g) => g.key)).toEqual(["high", "low"])
  })
  it("keeps projects in the order they first appear", () => {
    const groups = groupCards([card(1, "low", "b"), card(2, "high", "a"), card(3, "normal", "b")], "project")
    expect(groups.map((g) => g.key)).toEqual(["b", "a"])
  })
})
