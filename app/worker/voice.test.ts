import { describe, expect, it } from "vitest"
import { VOICE_TOOLS } from "@shared/voice"
import { instructions } from "./voice"

describe("voice instructions", () => {
  const text = instructions("Waiting now: 0 cards.", 600)
  it("tells the agent to act at once and never narrate", () => {
    expect(text).toMatch(/Act at once/)
    expect(text).toMatch(/Never say that you are using a tool/)
    expect(text).not.toMatch(/confirmed|read it back|spoken yes/i)
  })
  it("separates snooze from skip, and keeps addresses short", () => {
    expect(text).toMatch(/Snooze when he says snooze, later or tomorrow/)
    expect(text).toMatch(/Skip a card only when he says skip or next/)
    expect(text).toMatch(/Never spell out an email address/)
  })
  it("opens by asking what he feels like working on, not with a greeting", () => {
    expect(text).toMatch(/Open with one short question/)
    expect(text).toMatch(/what he feels like working on today/)
    expect(text).toMatch(/counts per project/)
    expect(text).not.toMatch(/greeting him/)
  })
  it("has no confirmation argument on any tool", () => {
    for (const t of VOICE_TOOLS) expect(JSON.stringify(t.parameters)).not.toContain("confirmed")
  })
})
