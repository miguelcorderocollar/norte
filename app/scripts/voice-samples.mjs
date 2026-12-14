// Makes the short voice samples Settings plays (#167): one MP3 per voice in shared/voice.ts, in public/voices/.
// Run from app/: `node scripts/voice-samples.mjs [path/to/.dev.vars]`. Needs OPENAI_API_KEY there and ffmpeg on PATH.
// It reads the key from the file and never prints it. A voice the TTS model refuses is reported and skipped.
// Cost: about 10 seconds of TTS per voice, a fraction of a cent in all.
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const MODEL = "gpt-4o-mini-tts"
const TEXT =
  "Norte has three cards waiting. The first one is from Cancha: should the new sign-in page ship today, or wait for your review tomorrow? The agent suggests shipping today."
const STYLE = "Calm, warm and clear, at a natural pace, like a helpful assistant on a phone call."

const varsFile = process.argv[2] ?? ".dev.vars"
const line = readFileSync(varsFile, "utf8")
  .split("\n")
  .find((l) => l.startsWith("OPENAI_API_KEY="))
const key = line?.slice("OPENAI_API_KEY=".length).trim().replace(/^["']|["']$/g, "")
if (!key) {
  console.error(`No OPENAI_API_KEY in ${varsFile}.`)
  process.exit(1)
}

// The voice list lives in shared/voice.ts; read it from there so the samples follow it.
const src = readFileSync("shared/voice.ts", "utf8")
const voices = [...(src.match(/export const VOICES = \[([^\]]+)\]/)?.[1] ?? "").matchAll(/"([a-z]+)"/g)].map((m) => m[1])
if (!voices.length) throw new Error("Couldn't read VOICES from shared/voice.ts")

mkdirSync("public/voices", { recursive: true })
const missing = []
for (const voice of voices) {
  const res = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, voice, input: TEXT, instructions: STYLE, response_format: "mp3" }),
  })
  if (!res.ok) {
    // OpenAI's error text names the voice or the model, never the key.
    console.log(`${voice}: skipped (${res.status} ${(await res.text()).slice(0, 160)})`)
    missing.push(voice)
    continue
  }
  const raw = join(tmpdir(), `norte-voice-${voice}.mp3`)
  writeFileSync(raw, Buffer.from(await res.arrayBuffer()))
  const out = `public/voices/${voice}.mp3`
  // Mono, 24 kHz, 32 kbps: speech still sounds clean, and 10 seconds is about 40 KB.
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", raw, "-ac", "1", "-ar", "24000", "-b:a", "32k", "-map_metadata", "-1", out])
  rmSync(raw)
  const secs = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", out]).toString().trim()
  console.log(`${voice}: ${out} ${Math.round(statSync(out).size / 1024)} KB, ${Number(secs).toFixed(1)} s`)
}
if (missing.length) console.log(`No sample for: ${missing.join(", ")}`)
