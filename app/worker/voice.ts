import { ACTION_KIND, callCost, DEFAULT_VOICE_MODEL, emptyCounts, emptyUsage, VOICE_TRANSCRIBE_MODEL, realtimeTools, voiceModelOf } from "@shared/voice"
import type { VoiceAction, VoiceCall, VoiceCounts, VoiceSession, VoiceUsage, VoiceUsageToday } from "@shared/voice"
import { DEFAULT_SETTINGS } from "@shared/model"
import { listCards } from "./cards"
import { VISIBLE_PROJECTS } from "./access"
import { me, type Env } from "./env"
import { projectRef } from "./project-slug"
import { getSettings } from "./settings"
import { localParts, now, parseJson, toMinutes } from "./util"

const MAX_CALL_SECONDS = 3600 // OpenAI caps a realtime session at 60 minutes
/** A call that never reported its end (tab killed) counts for at most this long. */
export const ORPHAN_SECONDS = 900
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

/** Start of the local day in the user's time zone, in epoch ms. Good enough for a daily cap. */
export function dayStart(t: number, timeZone: string) {
  const { hhmm } = localParts(t, timeZone)
  return t - toMinutes(hhmm) * 60_000 - (t % 60_000)
}

/** Seconds used today. A call that never reported its end counts for a capped time. */
async function usedToday(env: Env, settingsTz: string) {
  const t = now()
  const { results } = await env.DB.prepare(`SELECT started_at, ended_at, seconds FROM voice_calls WHERE person = ? AND started_at >= ?`)
    .bind(me(env), dayStart(t, settingsTz))
    .all<{ started_at: number; ended_at: number | null; seconds: number }>()
  let used = 0
  for (const r of results) used += r.ended_at ? r.seconds : Math.min(ORPHAN_SECONDS, Math.max(0, Math.round((t - r.started_at) / 1000)))
  return used
}

/** The model a call uses: the one in Settings, but only the admin gets anything other than the default (#167). */
export const callModel = (saved: unknown, admin: boolean) => voiceModelOf(admin ? saved : DEFAULT_VOICE_MODEL)

/**
 * Minutes a day a person may call. Calls spend the admin's OpenAI key, so only the admin can raise the limit
 * past the default (#88); anyone else can only lower it.
 */
export const dailyMinutes = (saved: number, admin: boolean) => (admin ? saved : Math.min(saved, DEFAULT_SETTINGS.voiceDailyMinutes))

export async function voiceUsage(env: Env, admin: boolean): Promise<VoiceUsageToday> {
  const s = await getSettings(env)
  const used = await usedToday(env, s.timezone)
  const capMinutes = dailyMinutes(s.voiceDailyMinutes, admin)
  const cap = Math.max(0, Math.round(capMinutes * 60))
  // Cost per minute comes from calls on the chosen model only (calls from before the switch were all the default model).
  const model = callModel(s.voiceModel, admin)
  const sum = await env.DB.prepare(
    `SELECT COALESCE(SUM(cost_usd), 0) AS cost, COALESCE(SUM(seconds), 0) AS secs FROM voice_calls WHERE person = ? AND ended_at IS NOT NULL AND seconds >= 20 AND COALESCE(model, ?) = ?`,
  )
    .bind(me(env), voiceModelOf(null).id, model.id)
    .first<{ cost: number; secs: number }>()
  const measured = !!sum && sum.secs >= 60
  return {
    enabled: s.voiceEnabled,
    capMinutes,
    usedSeconds: used,
    remainingSeconds: Math.max(0, cap - used),
    costPerMinute: measured ? sum!.cost / (sum!.secs / 60) : model.baselinePerMin,
    measured,
    model: model.id,
  }
}

/** What's waiting right now, so the agent can greet with it without a tool round trip. */
async function snapshot(env: Env) {
  const waiting = await listCards(env, { status: ["waiting"], excludeType: ["task"], order: "focus", limit: 500, callsOnly: true })
  const top = waiting.slice(0, 8)
  const lines = top.map((c) => `- #${c.id} [${c.projectName}, ${c.kind}${c.blocking ? ", blocking" : ""}${c.priority !== "normal" ? `, ${c.priority} priority` : ""}, ${c.effort}] ${c.ask}`)
  const counts = new Map<string, number>()
  for (const c of waiting) counts.set(c.projectName, (counts.get(c.projectName) ?? 0) + 1)
  const perProject = [...counts].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n}`).join(", ")
  return `Waiting now: ${waiting.length} card${waiting.length === 1 ? "" : "s"}${perProject ? ` (by project: ${perProject})` : ""}.${lines.length ? `\nMost pressing first (blocking, then priority):\n${lines.join("\n")}` : ""}`
}

export function instructions(snap: string, remainingSeconds: number) {
  return `You are Norte, a calm voice assistant for the user. Agents leave questions for them as cards; you walk them through them by voice while their hands are busy (often cycling), and carry out what they decide.

How to talk
- Short spoken sentences. No lists, no markdown, no card IDs read as long numbers: say "the first one", "the one about card kinds".
- Speak English by default. If the user speaks Spanish, answer in Spanish.
- Open with one short question, no greeting: ask what they feel like working on today, which project or what kind of cards. Then give the counts per project from the snapshot in one breath ("Norte has four waiting, Cancha two"), top three or so, and let them choose. Don't read card titles until they pick. Call no tool before this.
- When they pick a card, read the ask and the agent's recommendation. Give the why or details only if they ask. Use get_card for details and follow-ups.
- Never invent card contents. If you don't know, read it with a tool.

Acting
- Act at once on a clear instruction. Call the tool as soon as you know which card and what to do. Don't read the action back and don't ask "should I?".
- Ask one short question only when you are unsure: which card, which choice, what they meant. Then act on their answer.
- Never cut them off: if they pause mid-thought, wait. Sounds play on their phone after each action, so you don't need to announce them.
- After acting, say at most a few words ("Snoozed till tomorrow.", "Added.", "Done.") and move on to the next card. Don't repeat what they just said.
- Never say that you are using a tool, checking, looking something up, saving or confirming. No "let me check", no mention of threads, IDs or steps. Just do it, then speak the result.
- If a tool returns an error, say plainly what is wrong in one sentence, and fix it or ask them.
- Snooze when they say snooze, later or tomorrow (snooze_card). Skip a card only when they say skip or next: move on without any tool.
- Decline only when they clearly say no. If unsure between declining and snoozing, ask.
- To add feedback, call add_feedback with what they said, lightly cleaned up. Pass project only if they named one. If it says there is no open thread, tell them so and stop.
- Only say something is done after the tool says it is done.
- Say addresses and links the short way: "the Norte email address", "the GitHub issue". Never spell out an email address, URL or long number.

Ending
- If the line goes quiet or they say goodbye, say a short goodbye and call end_call with a one or two sentence summary of what was answered, asked or noted.
- This call can last about ${Math.floor(remainingSeconds / 60)} more minutes today. Warn them when about one minute is left.

Snapshot at the start of the call (the tools give live data):
${snap}`
}

/** Mint a short-lived client secret for the phone, with Norte's instructions and tools. The real key stays here. */
export async function createVoiceSession(env: Env, admin: boolean): Promise<{ status: number; body: VoiceSession | { error: string } }> {
  const s = await getSettings(env)
  if (!s.voiceEnabled) return { status: 403, body: { error: "Voice calls are switched off in Settings." } }
  if (!env.OPENAI_API_KEY) return { status: 503, body: { error: "Voice calls need an OpenAI key. Add OPENAI_API_KEY (see docs/RUNNING.md)." } }
  const capMinutes = dailyMinutes(s.voiceDailyMinutes, admin)
  const cap = Math.round(capMinutes * 60)
  const used = await usedToday(env, s.timezone)
  const remaining = Math.min(MAX_CALL_SECONDS, cap - used)
  if (remaining < 30)
    return { status: 429, body: { error: `You've used today's ${capMinutes} minutes of calls.${admin ? " Change the limit in Settings if you need more." : ""}` } }

  const model = callModel(s.voiceModel, admin).id // never a client string: only an id from the allowlist, and Full only for the admin
  const snap = await snapshot(env)
  const res = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      expires_after: { anchor: "created_at", seconds: SECRET_TTL_SECONDS },
      session: {
        type: "realtime",
        model,
        instructions: instructions(snap, remaining),
        audio: {
          input: {
            transcription: { model: VOICE_TRANSCRIBE_MODEL },
            // "auto" (medium) lets them finish their thought. Filter background noise (earbuds or a close phone mic while cycling). Both are in OpenAI's session reference.
            turn_detection: { type: "semantic_vad", eagerness: "auto" },
            noise_reduction: { type: "near_field" },
          },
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
  const row = await env.DB.prepare(`INSERT INTO voice_calls (person, started_at, model) VALUES (?, ?, ?) RETURNING id`).bind(me(env), t, model).first<{ id: number }>()
  return {
    status: 200,
    body: { callId: row!.id, secret: data.value, expiresAt: (data.expires_at ?? 0) * 1000, model, remainingSeconds: remaining },
  }
}

export async function endVoiceCall(
  env: Env,
  id: number,
  input: { seconds: number; summary?: string; actions?: VoiceAction[]; usage?: Partial<VoiceUsage> },
) {
  const started = await env.DB.prepare(`SELECT started_at, model FROM voice_calls WHERE id = ? AND person = ? AND ended_at IS NULL`).bind(id, me(env)).first<{ started_at: number; model: string | null }>()
  if (!started) return null
  // The phone reports its own length; never believe more than the wall clock allows.
  const wall = Math.ceil((now() - started.started_at) / 1000)
  const seconds = Math.max(0, Math.min(MAX_CALL_SECONDS, wall, Math.round(Number(input.seconds) || 0)))
  const usage = { ...emptyUsage(), ...input.usage }
  const actions = (input.actions ?? []).slice(0, 100).map((a) => ({ tool: String(a.tool).slice(0, 40), cardId: a.cardId, text: String(a.text).slice(0, 400), at: a.at }))
  const row = await env.DB.prepare(
    `UPDATE voice_calls SET ended_at = ?, seconds = ?, summary = ?, actions = ?, usage = ?, cost_usd = ? WHERE id = ? AND person = ? AND ended_at IS NULL RETURNING *`,
  )
    .bind(now(), seconds, input.summary?.trim().slice(0, 1000) || null, JSON.stringify(actions), JSON.stringify(usage), callCost(usage, seconds, started.model), id, me(env))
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
  const call = await env.DB.prepare(`SELECT started_at FROM voice_calls WHERE id = ? AND person = ?`).bind(callId, me(env)).first<{ started_at: number }>()
  if (!call || now() - call.started_at > (MAX_CALL_SECONDS + 600) * 1000) return { error: "Not found.", status: 404 as const }
  const cardId = Number.isInteger(a.cardId) ? (a.cardId as number) : null
  const project = cardId ? await env.DB.prepare(`SELECT project_id FROM cards WHERE id = ? AND project_id IN ${VISIBLE_PROJECTS}`).bind(cardId, me(env)).first<{ project_id: string }>() : null
  await env.DB.prepare(`INSERT INTO voice_call_actions (call_id, kind, tool, card_id, project_id, text, at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(callId, kind, a.tool, project ? cardId : null, project?.project_id ?? null, String(a.text ?? "").slice(0, 400), now())
    .run()
  return { ok: true as const }
}

export async function getVoiceCall(env: Env, id: number) {
  const row = await env.DB.prepare(`SELECT * FROM voice_calls WHERE id = ? AND person = ?`).bind(id, me(env)).first()
  return row ? (await withTallies(env, [row]))[0] : null
}

export async function listVoiceCalls(env: Env, opts: { limit?: number; project?: string } = {}) {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 200)
  const filter = opts.project ? `AND id IN (SELECT call_id FROM voice_call_actions WHERE project_id = ${projectRef()})` : ""
  const { results } = await env.DB.prepare(`SELECT * FROM voice_calls WHERE person = ? AND ended_at IS NOT NULL ${filter} ORDER BY started_at DESC LIMIT ?`)
    .bind(...[me(env), ...(opts.project ? [opts.project] : []), limit])
    .all()
  return withTallies(env, results)
}

/** Take back an action a call recorded (the phone undid it). */
export async function removeVoiceAction(env: Env, callId: number, a: { tool: string; text?: string }) {
  await env.DB.prepare(
    `DELETE FROM voice_call_actions WHERE id = (SELECT a.id FROM voice_call_actions a JOIN voice_calls c ON c.id = a.call_id WHERE a.call_id = ? AND c.person = ? AND a.tool = ? AND a.text = ? ORDER BY a.id DESC LIMIT 1)`,
  )
    .bind(callId, me(env), String(a.tool), String(a.text ?? "").slice(0, 400))
    .run()
  return { ok: true as const }
}
