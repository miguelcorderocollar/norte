import { VISIBLE_PROJECTS } from "./access"
import { me, type Env } from "./env"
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

const EN = new Set("the a an and or to of in is it that this for on with as are be was i you we my me not but have has do does should would can will so if at by from about what which when there their they he she".split(" "))
const ES = new Set("el la los las un una unos unas y o de del en es que por para con no se lo al como pero mi me te yo tu su sus más muy está están hay debería quiero creo esto esta eso también cuando donde qué cómo".split(" "))
/** Letters English and Spanish never use. Whisper's wrong guesses (Icelandic, Welsh, Nynorsk…) show up with these. */
const FOREIGN_LETTERS = /[ðþæøåöäßœłşğčšžřěő]/i

function words(text: string) {
  return text.toLowerCase().match(/[\p{L}']+/gu) ?? []
}
/** How English or Spanish the text looks, 0 to 1: the share of words that are common in that language. */
export function languageScore(text: string, lang: "en" | "es") {
  const w = words(text)
  if (!w.length) return 0
  const set = lang === "en" ? EN : ES
  return w.filter((x) => set.has(x)).length / w.length
}
/** True when the text is probably not English or Spanish: foreign letters, or several words and none of them common ones. */
export function looksWrongLanguage(text: string) {
  const w = words(text)
  if (w.length < 2) return false
  if (FOREIGN_LETTERS.test(text)) return true
  return w.length >= 4 && languageScore(text, "en") === 0 && languageScore(text, "es") === 0
}

/** Names Whisper tends to mishear; a hint in the prompt steers both language and spelling. */
async function hint(env: Env) {
  const { results } = await env.DB.prepare(`SELECT name FROM projects WHERE id IN ${VISIBLE_PROJECTS} AND archived_at IS NULL ORDER BY last_activity_at DESC LIMIT 8`).bind(me(env)).all<{ name: string }>().catch(() => ({ results: [] as { name: string }[] }))
  const names = results.map((r) => r.name.slice(0, 30)).join(", ")
  return `Feedback notes for coding agents, spoken in English or Spanish.${names ? ` Projects: ${names}.` : ""}`
}

async function call(env: Env, doFetch: typeof fetch, audio: ArrayBuffer, contentType: string, model: string, extra: { language?: string; prompt?: string }) {
  const res = await doFetch("https://openrouter.ai/api/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "Content-Type": "application/json", "X-Title": "Norte" },
    body: JSON.stringify({ model, input_audio: { data: base64(audio), format: formatFor(contentType) }, ...extra }),
  })
  if (!res.ok) return { error: `Transcription failed (${res.status}): ${(await res.text()).slice(0, 300)}` } as const
  const data = (await res.json()) as { text?: string }
  return { text: (data.text ?? "").trim() } as const
}

/**
 * Sends a voice note to OpenRouter and returns the text. The audio is not stored anywhere.
 * A language set in Settings is passed straight to the model. On Auto, Whisper's own detection is shaky on short,
 * noisy clips (one came out as Icelandic), so we add a hint and, if the text doesn't look like English or Spanish,
 * try again with each and keep the one that looks most like its language. The retry costs a fraction of a cent and only runs on bad output.
 */
export async function transcribe(env: Env, audio: ArrayBuffer, contentType: string, doFetch: typeof fetch = fetch) {
  if (!env.OPENROUTER_API_KEY) {
    return { error: "Transcription isn't set up: add OPENROUTER_API_KEY (see docs/RUNNING.md)." } as const
  }
  const settings = await getSettings(env)
  const model = settings.transcriptionModel
  const lang = settings.transcriptionLanguage.trim()
  if (lang) return call(env, doFetch, audio, contentType, model, { language: lang })
  const first = await call(env, doFetch, audio, contentType, model, { prompt: await hint(env) })
  if ("error" in first || !looksWrongLanguage(first.text)) return first
  console.warn("transcription looked like the wrong language; retrying in English and Spanish")
  const tries = await Promise.all((["en", "es"] as const).map(async (language) => ({ language, r: await call(env, doFetch, audio, contentType, model, { language }) })))
  const ok = tries.flatMap(({ language, r }) => {
    const text = "text" in r ? r.text : undefined
    return text === undefined ? [] : [{ text, score: languageScore(text, language) }]
  })
  ok.sort((a, b) => b.score - a.score)
  return ok.length ? ({ text: ok[0].text } as const) : first
}
