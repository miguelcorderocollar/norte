import { transcribeAudio } from "./api"

/** What the screen shows for a voice note until its transcript arrives. Never what gets sent to the server. */
export const TRANSCRIBING = "Transcribing…"

/** A recording on its way to becoming text. The audio stays here until the transcript is in, so a failure can be retried. */
export type VoiceNote = { blob: Blob; prefix: string; text: Promise<string> }

/** Start transcribing now. `prefix` is what was already typed in the box; the transcript is added after it. */
export function transcribeNote(blob: Blob, prefix = ""): VoiceNote {
  const text = transcribeAudio(blob).then(({ text }) => {
    if (!text) throw new Error("Couldn't hear anything in that note.")
    return prefix ? `${prefix} ${text}` : text
  })
  text.catch(() => {}) // the write that awaits it reports the failure
  return { blob, prefix, text }
}

/** The text to show while the transcript is pending. */
export const pendingText = (prefix: string) => (prefix ? `${prefix} ${TRANSCRIBING}` : TRANSCRIBING)

/** Transcription failed (as opposed to the server write). Nothing was sent. */
export class VoiceFailed extends Error {}
