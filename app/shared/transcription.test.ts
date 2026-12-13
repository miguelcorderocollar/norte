import { describe, expect, it } from "vitest"
import { DEFAULT_SETTINGS, formatPerHour, isTranscriptionModel, TRANSCRIPTION_MODELS } from "./model"

describe("transcription models", () => {
  it("offers 3 to 4 models and the default is one of them", () => {
    expect(TRANSCRIPTION_MODELS.length).toBeGreaterThanOrEqual(3)
    expect(TRANSCRIPTION_MODELS.length).toBeLessThanOrEqual(4)
    expect(isTranscriptionModel(DEFAULT_SETTINGS.transcriptionModel)).toBe(true)
  })
  it("rejects anything not on the list", () => {
    expect(isTranscriptionModel("some/free-text-model")).toBe(false)
    expect(isTranscriptionModel(undefined)).toBe(false)
  })
  it("formats prices per hour", () => {
    expect(formatPerHour(0.0108)).toBe("$0.0108/hour")
    expect(formatPerHour(0.18)).toBe("$0.18/hour")
    expect(formatPerHour(0.36)).toBe("$0.36/hour")
  })
})
