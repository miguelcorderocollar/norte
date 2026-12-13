import { ACTION_KIND, callCost, emptyCounts, emptyUsage, VOICE_MODEL, VOICE_TRANSCRIBE_MODEL, BASELINE_COST_PER_MIN, realtimeTools } from "@shared/voice"
import type { VoiceAction, VoiceCall, VoiceCounts, VoiceSession, VoiceUsage, VoiceUsageToday } from "@shared/voice"
import { listCards } from "./cards"
import { PERSON, type Env } from "./env"
import { getSettings } from "./settings"
import { localParts, now, parseJson, toMinutes } from "./util"

const MAX_CALL_SECONDS = 3600 // OpenAI caps a realtime session at 60 minutes
/** A call that never reported its end (tab killed) counts for at most this long. */
const ORPHAN_SECONDS = 900
const SECRET_TTL_SECONDS = 60 // the phone connects within a couple of seconds

function rowToCall(r: Record<string, unknown>): VoiceCall {
  return {
    id: r.id as number,
    startedAt: r.started_at as number,
    endedAt: (r.ended_at as number) ?? null,
    seconds: r.seconds as number,
    summary: (r.summary as string) ?? null,
    actions: parseJson<VoiceAction[]>(r.actions, []),
    counts: emptyCounts(),
    projects: [],
    costUsd: r.cost_usd as number,
  }
}

/** Start of the local day in Miguel's time zone, in epoch ms. Good enough for a daily cap. */
function dayStart(t: number, timeZone: string) {
  const { hhmm } = localParts(t, timeZone)
  return t - toMinutes(hhmm) * 60_000 - (t % 60_000)
}

/** Seconds used today. A call that never reported its end counts for a capped time. */
async function usedToday(env: Env, settingsTz: string) {
  const t = now()
  const { results } = await env.DB.prepare(`SELECT started_at, ended_at, seconds FROM voice_calls WHERE person = ? AND started_at >= ?`)
    .bind(PERSON, dayStart(t, settingsTz))
    .all<{ started_at: number; ended_at: number | null; seconds: number }>()
  let used = 0
  for (const r of results) used += r.ended_at ? r.seconds : Math.min(ORPHAN_SECONDS, Math.max(0, Math.round((t - r.started_at) / 1000)))
  return used
}

export async function voiceUsage(env: Env): Promise<VoiceUsageToday> {
  const s = await getSettings(env)
  const used = await usedToday(env, s.timezone)
  const cap = Math.max(0, Math.round(s.voiceDailyMinutes * 60))
  const sum = await env.DB.prepare(`SELECT COALESCE(SUM(cost_usd), 0) AS cost, COALESCE(SUM(seconds), 0) AS secs FROM voice_calls WHERE person = ? AND ended_at IS NOT NULL AND seconds >= 20`)
    .bind(PERSON)
    .first<{ cost: number; secs: number }>()
  const measured = !!sum && sum.secs >= 60
  return {
    enabled: s.voiceEnabled,
    capMinutes: s.voiceDailyMinutes,
    usedSeconds: used,
    remainingSeconds: Math.max(0, cap - used),
    costPerMinute: measured ? sum!.cost / (sum!.secs / 60) : BASELINE_COST_PER_MIN,
    measured,
  }
}

/** What's waiting right now, so the agent can greet with it without a tool round trip. */
async function snapshot(env: Env) {
  const waiting = await listCards(env, { status: ["waiting"], order: "focus", limit: 500 })
  const top = waiting.slice(0, 8)
  const lines = top.map((c) => `- #${c.id} [${c.projectName}, ${c.kind}${c.blocking ? ", blocking" : ""}, ${c.effort}] ${c.ask}`)
  return `Waiting now: ${waiting.length} card${waiting.length === 1 ? "" : "s"}.${lines.length ? `\nMost pressing first:\n${lines.join("\n")}` : ""}`
}

function instructions(snap: string, remainingSeconds: number) {
  return `You are Norte, a calm voice assistant for Miguel. Agents leave questions for him as cards; you walk him through them by voice while his hands are busy (often cycling), and carry out what he decides.

How to talk
- Short spoken sentences. No lists, no markdown, no card IDs read as long numbers: say "the first one", "the one about card kinds".
- Speak English by default. If Miguel speaks Spanish, answer in Spanish.
- Start by greeting him in one sentence and saying what's waiting: the count in words, then the first two or three topics by name. Ask where he wants to start. Don't read every card. Use the snapshot for this; call no tool before the greeting.
- When he picks a card, read the ask and the agent's recommendation. Give the why or details only if he asks. Use get_card for details and follow-ups.
- Never invent card contents. If you don't know, read it with a tool.

Actions need a spoken yes
- answer_card, ask_for_more, snooze_card, decline_card, add_note and add_feedback change things. First call the tool with confirmed=false. It returns what to read back. Say it to Miguel plainly and exactly (it is the only thing that will run) ("Answer yes to 'ship the card kinds', right?") and stop talking.
- Only after Miguel says yes (or "sí", "go ahead", "do it") in a new turn, call the same tool again with the same arguments and confirmed=true. If he says no or changes it, don't run it; adjust and read back again.
- Never set confirmed=true in the same turn you proposed, and never tell Miguel something is done before the tool says done. After it runs, say what happened in a few words and offer the next card.
- Decline only when he clearly says no. If unsure between declining and snoozing, ask.

Ending
- If the line goes quiet or he says goodbye, say a short goodbye and call end_call with a one or two sentence summary of what was answered, asked or noted.
- This call can last about ${Math.floor(remainingSeconds / 60)} more minutes today. Warn him when about one minute is left.

Snapshot at the start of the call (the tools give live data):
${snap}`
}

/** Mint a short-lived client secret for the phone, with Norte's instructions and tools. The real key stays here. */
export async function createVoiceSession(env: Env): Promise<{ status: number; body: VoiceSession | { error: string } }> {
  const s = await getSettings(env)
  if (!s.voiceEnabled) return { status: 403, body: { error: "Voice calls are switched off in Settings." } }
  if (!env.OPENAI_API_KEY) return { status: 503, body: { error: "Voice calls need an OpenAI key. Add OPENAI_API_KEY (see docs/RUNNING.md)." } }
  const cap = Math.round(s.voiceDailyMinutes * 60)
  const used = await usedToday(env, s.timezone)
  const remaining = Math.min(MAX_CALL_SECONDS, cap - used)
  if (remaining < 30) return { status: 429, body: { error: `You've used today's ${s.voiceDailyMinutes} minutes of calls. Change the limit in Settings if you need more.` } }

  const snap = await snapshot(env)
  const res = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      expires_after: { anchor: "created_at", seconds: SECRET_TTL_SECONDS },
      session: {
        type: "realtime",
        model: VOICE_MODEL,
        instructions: instructions(snap, remaining),
        audio: {
          input: { transcription: { model: VOICE_TRANSCRIBE_MODEL }, turn_detection: { type: "semantic_vad", eagerness: "medium" } },
          output: { voice: s.voiceName },
        },
        tools: realtimeTools(),
        tool_choice: "auto",
      },
    }),
  })
  if (!res.ok) {
    console.error("OpenAI client_secrets failed", res.status, (await res.text()).slice(0, 300))
    return { status: 502, body: { error: "Couldn't start the call. OpenAI refused the session." } }
  }
  const data = (await res.json()) as { value?: string; expires_at?: number }
  if (!data.value) return { status: 502, body: { error: "Couldn't start the call. OpenAI sent no secret." } }

  const t = now()
  const row = await env.DB.prepare(`INSERT INTO voice_calls (person, started_at) VALUES (?, ?) RETURNING id`).bind(PERSON, t).first<{ id: number }>()
  return {
    status: 200,
    body: { callId: row!.id, secret: data.value, expiresAt: (data.expires_at ?? 0) * 1000, model: VOICE_MODEL, remainingSeconds: remaining },
  }
}

export async function endVoiceCall(
  env: Env,
  id: number,
  input: { seconds: number; summary?: string; actions?: VoiceAction[]; usage?: Partial<VoiceUsage> },
) {
  const started = await env.DB.prepare(`SELECT started_at FROM voice_calls WHERE id = ? AND person = ? AND ended_at IS NULL`).bind(id, PERSON).first<{ started_at: number }>()
  if (!started) return null
  // The phone reports its own length; never believe more than the wall clock allows.
  const wall = Math.ceil((now() - started.started_at) / 1000)
  const seconds = Math.max(0, Math.min(MAX_CALL_SECONDS, wall, Math.round(Number(input.seconds) || 0)))
  const usage = { ...emptyUsage(), ...input.usage }
  const actions = (input.actions ?? []).slice(0, 100).map((a) => ({ tool: String(a.tool).slice(0, 40), cardId: a.cardId, text: String(a.text).slice(0, 400), at: a.at }))
  const row = await env.DB.prepare(
    `UPDATE voice_calls SET ended_at = ?, seconds = ?, summary = ?, actions = ?, usage = ?, cost_usd = ? WHERE id = ? AND person = ? AND ended_at IS NULL RETURNING *`,
  )
    .bind(now(), seconds, input.summary?.trim().slice(0, 1000) || null, JSON.stringify(actions), JSON.stringify(usage), callCost(usage, seconds), id, PERSON)
    .first()
  return row ? getVoiceCall(env, id) : null
}

/** Fill in counts and projects from the recorded actions. Older calls without rows fall back to the phone's own list. */
async function withTallies(env: Env, rows: Record<string, unknown>[]) {
  const calls = rows.map(rowToCall)
  if (!calls.length) return calls
  const marks = calls.map(() => "?").join(",")
  const ids = calls.map((c) => c.id)
  const [kinds, projects] = await Promise.all([
    env.DB.prepare(`SELECT call_id, kind, COUNT(*) AS n FROM voice_call_actions WHERE call_id IN (${marks}) GROUP BY call_id, kind`).bind(...ids).all<{ call_id: number; kind: keyof VoiceCounts; n: number }>(),
    env.DB.prepare(`SELECT DISTINCT a.call_id, p.id, p.name FROM voice_call_actions a JOIN projects p ON p.id = a.project_id WHERE a.call_id IN (${marks}) ORDER BY p.name`).bind(...ids).all<{ call_id: number; id: string; name: string }>(),
  ])
  const byId = new Map(calls.map((c) => [c.id, c]))
  const recorded = new Set<number>()
  for (const k of kinds.results) {
    const c = byId.get(k.call_id)
    if (c && k.kind in c.counts) {
      c.counts[k.kind] = k.n
      recorded.add(k.call_id)
    }
  }
  for (const p of projects.results) byId.get(p.call_id)?.projects.push({ id: p.id, name: p.name })
  for (const c of calls) {
    if (recorded.has(c.id)) continue
    for (const a of c.actions) {
      const kind = ACTION_KIND[a.tool]
      if (kind) c.counts[kind]++
    }
  }
  return calls
}

/** Record one change a call's tool just made. Called by the phone after the tool succeeded. */
export async function recordVoiceAction(env: Env, callId: number, a: { tool: string; cardId?: number; text?: string; at?: number }) {
  const kind = ACTION_KIND[String(a.tool)]
  if (!kind) return { error: "Not an action tool.", status: 400 as const }
  const call = await env.DB.prepare(`SELECT started_at FROM voice_calls WHERE id = ? AND person = ?`).bind(callId, PERSON).first<{ started_at: number }>()
  if (!call || now() - call.started_at > (MAX_CALL_SECONDS + 600) * 1000) return { error: "Not found.", status: 404 as const }
  const cardId = Number.isInteger(a.cardId) ? (a.cardId as number) : null
  const project = cardId ? await env.DB.prepare(`SELECT project_id FROM cards WHERE id = ?`).bind(cardId).first<{ project_id: string }>() : null
  await env.DB.prepare(`INSERT INTO voice_call_actions (call_id, kind, tool, card_id, project_id, text, at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(callId, kind, a.tool, project ? cardId : null, project?.project_id ?? null, String(a.text ?? "").slice(0, 400), now())
    .run()
  return { ok: true as const }
}

export async function getVoiceCall(env: Env, id: number) {
  const row = await env.DB.prepare(`SELECT * FROM voice_calls WHERE id = ? AND person = ?`).bind(id, PERSON).first()
  return row ? (await withTallies(env, [row]))[0] : null
}

export async function listVoiceCalls(env: Env, opts: { limit?: number; project?: string } = {}) {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 200)
  const filter = opts.project ? `AND id IN (SELECT call_id FROM voice_call_actions WHERE project_id = ?)` : ""
  const { results } = await env.DB.prepare(`SELECT * FROM voice_calls WHERE person = ? AND ended_at IS NOT NULL ${filter} ORDER BY started_at DESC LIMIT ?`)
    .bind(...[PERSON, ...(opts.project ? [opts.project] : []), limit])
    .all()
  return withTallies(env, results)
}
