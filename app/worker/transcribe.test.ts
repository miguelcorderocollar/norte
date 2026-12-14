import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it, vi } from "vitest"
import type { Env } from "./env"
import { languageScore, looksWrongLanguage, transcribe } from "./transcribe"
import { fakeD1 } from "./test/fake-d1"

function setup() {
  const { db, DB } = fakeD1()
  for (const f of readdirSync("migrations").sort()) db.exec(readFileSync(join("migrations", f), "utf8"))
  return { db, env: { DB, VIEWER: { person: "me", userId: null }, OPENROUTER_API_KEY: "k" } as unknown as Env }
}
const audio = new ArrayBuffer(8)
/** Answers each call by the language it was asked for ("auto" when none). */
const whisper = (byLang: Record<string, string>) =>
  vi.fn(async (_u: string, init: RequestInit) => {
    const b = JSON.parse(init.body as string)
    return new Response(JSON.stringify({ text: byLang[b.language ?? "auto"] }))
  }) as unknown as typeof fetch

describe("voice note language (#139)", () => {
  it("spots text that isn't English or Spanish, like the Icelandic note", () => {
    expect(looksWrongLanguage("Hvað er það? de kulturarv…")).toBe(true)
    expect(looksWrongLanguage("Add a dark mode.")).toBe(false)
    expect(looksWrongLanguage("Añade un modo oscuro.")).toBe(false)
    expect(looksWrongLanguage("Esto es para Cancha, la tabla tarda mucho en cargar")).toBe(false)
    expect(looksWrongLanguage("Cancha")).toBe(false) // one word: nothing to judge
    expect(languageScore("the voice call should start", "en")).toBeGreaterThan(languageScore("the voice call should start", "es"))
  })

  it("on Auto, sends a hint naming the projects and keeps a good answer with one call", async () => {
    const { db, env } = setup()
    db.exec(`INSERT INTO projects (id, person, name, created_at, last_activity_at) VALUES ('cancha','me','Cancha',1,1)`)
    const f = whisper({ auto: " This is for Cancha, the table is slow." })
    expect(await transcribe(env, audio, "audio/webm;codecs=opus", f)).toEqual({ text: "This is for Cancha, the table is slow." })
    expect(f).toHaveBeenCalledTimes(1)
    const sent = JSON.parse((f as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1].body)
    expect(sent.language).toBeUndefined()
    expect(sent.prompt).toMatch(/English or Spanish/)
    expect(sent.prompt).toContain("Cancha")
  })

  it("on Auto, a wrong-language answer is retried in English and Spanish and the likelier one wins", async () => {
    const { env } = setup()
    const f = whisper({ auto: "Hvað er það? de kulturarv", en: "What is the cultural heritage", es: "Que es el cultural heredado" })
    expect(await transcribe(env, audio, "audio/webm", f)).toEqual({ text: "What is the cultural heritage" })
    expect(f).toHaveBeenCalledTimes(3)
  })

  it("a language set in Settings is passed as is, with no retry", async () => {
    const { db, env } = setup()
    db.exec(`INSERT INTO settings (person, data) VALUES ('me', '{"transcriptionLanguage":"es"}') ON CONFLICT(person) DO UPDATE SET data = excluded.data`)
    const f = whisper({ es: "Añade un modo oscuro." })
    expect(await transcribe(env, audio, "audio/webm", f)).toEqual({ text: "Añade un modo oscuro." })
    expect(f).toHaveBeenCalledTimes(1)
  })
})
