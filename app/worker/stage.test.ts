import { describe, expect, it } from "vitest"
import { guidelinesNotice, guidelinesStamp, imageCountNote, stageWarning } from "./stage"

const p = { id: "norte", stage: "building" as const, guidelines: "Just decide small things." }

describe("guidelinesNotice", () => {
  it("shows stage and guidelines the first time", () => {
    const n = guidelinesNotice(p, null)
    expect(n.text).toContain("norte is Building")
    expect(n.text).toContain("Just decide small things.")
  })
  it("stays quiet once the agent has seen this version", () => {
    const first = guidelinesNotice(p, null)
    expect(guidelinesNotice(p, first.stamp).text).toBe("")
  })
  it("shows again after the stage or guidelines change", () => {
    const seen = guidelinesStamp(p.stage, p.guidelines)
    expect(guidelinesNotice({ ...p, stage: "live" }, seen).text).toContain("is Live")
    expect(guidelinesNotice({ ...p, guidelines: "New rule." }, seen).text).toContain("New rule.")
  })
  it("works without guidelines", () => {
    expect(guidelinesNotice({ ...p, guidelines: null }, null).text).not.toContain("Project guidelines")
  })
})

describe("stageWarning", () => {
  it("warns on likely-reversible cards in building projects", () => {
    expect(stageWarning("building", "design", "tap")).toContain("decide easy-to-change things yourself")
    expect(stageWarning("building", "ideas", "tap")).toContain("Building")
  })
  it("stays quiet otherwise", () => {
    expect(stageWarning("live", "design", "tap")).toBe("")
    expect(stageWarning("building", "money", "tap")).toBe("")
    expect(stageWarning("building", "design", "think")).toBe("")
    expect(stageWarning(undefined, "design", "tap")).toBe("")
  })
})

describe("imageCountNote", () => {
  it("stays quiet for up to three images", () => {
    expect(imageCountNote(0)).toBe("")
    expect(imageCountNote(3)).toBe("")
  })
  it("adds a gentle note for four or more, without refusing", () => {
    expect(imageCountNote(4)).toContain("4 images")
    expect(imageCountNote(10)).toContain("The card was created as is")
  })
})
