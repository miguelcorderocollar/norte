import type { Env } from "./env"
import { getSettings } from "./settings"
import { base64 } from "./util"

function formatFor(contentType: string) {
  const t = contentType.toLowerCase()
  if (t.includes("webm")) return "webm"
  if (t.includes("ogg")) return "ogg"
  if (t.includes("mp4") || t.includes("m4a") || t.includes("aac")) return "m4a"
  if (t.includes("mpeg") || t.includes("mp3")) return "mp3"
  if (t.includes("wav")) return "wav"
  if (t.includes("flac")) return "flac"
  return "webm"
}

/** Sends a voice note to OpenRouter and returns the text. The audio is not stored anywhere. */
export async function transcribe(env: Env, audio: ArrayBuffer, contentType: string) {
  if (!env.OPENROUTER_API_KEY) {
    return { error: "Transcription isn't set up: add OPENROUTER_API_KEY (see docs/RUNNING.md)." } as const
  }
  const settings = await getSettings(env)
  const res = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
      "Content-Type": "application/json",
      "X-Title": "Norte",
    },
    body: JSON.stringify({
      model: settings.transcriptionModel,
      input_audio: { data: base64(audio), format: formatFor(contentType) },
      ...(settings.transcriptionLanguage ? { language: settings.transcriptionLanguage } : {}),
    }),
  })
  if (!res.ok) {
    const detail = await res.text()
    return { error: `Transcription failed (${res.status}): ${detail.slice(0, 300)}` } as const
  }
  const data = (await res.json()) as { text?: string }
  return { text: (data.text ?? "").trim() } as const
}
