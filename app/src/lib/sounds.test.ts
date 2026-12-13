import { describe, expect, it } from "vitest"
import { VOICE_TOOLS } from "@shared/voice"
import { SOUNDS, soundForTool, soundMs, type SoundKind } from "./sounds"

describe("sounds", () => {
  it("each action tool has its own sound; reads have none", () => {
    const writes = ["answer_card", "ask_for_more", "snooze_card", "decline_card", "add_note", "add_feedback"]
    const kinds = writes.map((t) => soundForTool(t))
    expect(kinds.every(Boolean)).toBe(true)
    expect(new Set(kinds).size).toBe(writes.length)
    for (const t of VOICE_TOOLS.filter((t) => !t.write)) expect(soundForTool(t.name)).toBeUndefined()
  })
  it("every sound is under 400 ms, quiet, and differs from the others", () => {
    const sig = new Set<string>()
    for (const k of Object.keys(SOUNDS) as SoundKind[]) {
      expect(soundMs(k)).toBeLessThan(400)
      expect(SOUNDS[k].gain).toBeLessThanOrEqual(0.07)
      sig.add(JSON.stringify(SOUNDS[k]))
    }
    expect(sig.size).toBe(Object.keys(SOUNDS).length)
  })
})
