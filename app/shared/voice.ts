// Voice calls: shared by the Worker (mints the session) and the phone (runs the call and the tools).

/** Cheap input transcription, so the call screen can show what you said. Billed per minute, separately. */
export const VOICE_TRANSCRIBE_MODEL = "gpt-4o-mini-transcribe"
export const VOICE_TRANSCRIBE_PER_MIN = 0.003

export const VOICES = ["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse"] as const
export type VoiceName = (typeof VOICES)[number]

export type VoicePrices = { audioIn: number; audioInCached: number; audioOut: number; textIn: number; textInCached: number; textOut: number }

/**
 * The realtime models a call can use. The server only ever sends an id from this list to OpenAI.
 * Prices are USD per 1M tokens (developers.openai.com/api/docs/pricing). Full model prices checked against
 * OpenAI's gpt-realtime-2.1 page (2026-12-14): about $0.10 a minute, as in #50.
 * `baselinePerMin` is the rough price before any call on that model has been measured.
 */
export const VOICE_MODELS = [
  {
    id: "gpt-realtime-2.1-mini",
    label: "Mini",
    baselinePerMin: 0.034,
    price: { audioIn: 10, audioInCached: 0.3, audioOut: 20, textIn: 0.6, textInCached: 0.06, textOut: 2.4 } as VoicePrices,
  },
  {
    id: "gpt-realtime-2.1",
    label: "Full",
    baselinePerMin: 0.1,
    price: { audioIn: 32, audioInCached: 0.4, audioOut: 64, textIn: 4, textInCached: 0.4, textOut: 24 } as VoicePrices,
  },
] as const
export type VoiceModelId = (typeof VOICE_MODELS)[number]["id"]
export const DEFAULT_VOICE_MODEL: VoiceModelId = "gpt-realtime-2.1-mini"
export const isVoiceModel = (id: unknown): id is VoiceModelId => VOICE_MODELS.some((m) => m.id === id)
/** The model for an id from settings or a stored call. Anything not on the list is the default. */
export const voiceModelOf = (id: unknown) => VOICE_MODELS.find((m) => m.id === id) ?? VOICE_MODELS.find((m) => m.id === DEFAULT_VOICE_MODEL)!

/** Summed `response.done` usage for one call. */
export type VoiceUsage = {
  audioIn: number
  audioInCached: number
  textIn: number
  textInCached: number
  audioOut: number
  textOut: number
}
export const emptyUsage = (): VoiceUsage => ({ audioIn: 0, audioInCached: 0, textIn: 0, textInCached: 0, audioOut: 0, textOut: 0 })

/** Cost in USD of one call: the model's tokens plus per-minute transcription. */
export function callCost(u: VoiceUsage, seconds: number, model: unknown = DEFAULT_VOICE_MODEL) {
  const PRICE = voiceModelOf(model).price
  const audioIn = Math.max(0, u.audioIn - u.audioInCached)
  const textIn = Math.max(0, u.textIn - u.textInCached)
  const tokens =
    (audioIn * PRICE.audioIn + u.audioInCached * PRICE.audioInCached + textIn * PRICE.textIn + u.textInCached * PRICE.textInCached + u.audioOut * PRICE.audioOut + u.textOut * PRICE.textOut) /
    1e6
  return tokens + (seconds / 60) * VOICE_TRANSCRIBE_PER_MIN
}

/** `threadId` and `itemId` are set for feedback added in a call, so the summary can link to it. */
export type VoiceAction = { tool: string; cardId?: number; threadId?: number; itemId?: number; text: string; at: number }

/** Where things a call touched live in the app. */
export const feedbackHref = (threadId: number, itemId?: number) => `/feedback/${threadId}${itemId ? `#i${itemId}` : ""}`
export const actionHref = (a: Pick<VoiceAction, "cardId" | "threadId" | "itemId">) =>
  a.threadId ? feedbackHref(a.threadId, a.itemId) : a.cardId ? `/cards/${a.cardId}` : null

/** What a call did, in the words of the summary. Each write tool maps to one. */
export type VoiceCounts = { answered: number; more: number; snoozed: number; declined: number; notes: number; feedback: number }
export const emptyCounts = (): VoiceCounts => ({ answered: 0, more: 0, snoozed: 0, declined: 0, notes: 0, feedback: 0 })
export const ACTION_KIND: Record<string, keyof VoiceCounts> = {
  answer_card: "answered",
  ask_for_more: "more",
  snooze_card: "snoozed",
  decline_card: "declined",
  add_note: "notes",
  add_feedback: "feedback",
}
export const COUNT_LABELS: Record<keyof VoiceCounts, [string, string]> = {
  answered: ["answered", "answered"],
  more: ["asked for more", "asked for more"],
  snoozed: ["snoozed", "snoozed"],
  declined: ["declined", "declined"],
  notes: ["note", "notes"],
  feedback: ["feedback", "feedback"],
}
export function countActions(actions: { tool: string }[]) {
  const c = emptyCounts()
  for (const a of actions) if (ACTION_KIND[a.tool]) c[ACTION_KIND[a.tool]]++
  return c
}
export const totalCounts = (c: VoiceCounts) => c.answered + c.more + c.snoozed + c.declined + c.notes + c.feedback

export type VoiceCall = {
  id: number
  startedAt: number
  endedAt: number | null
  seconds: number
  summary: string | null
  actions: VoiceAction[]
  /** Counted from what the tools did, recorded as it happened. */
  counts: VoiceCounts
  /** The projects whose cards it touched. */
  projects: { id: string; name: string }[]
  costUsd: number
}

export type VoiceUsageToday = {
  enabled: boolean
  capMinutes: number
  usedSeconds: number
  remainingSeconds: number
  /** Average over past calls, or a baseline when none are measured yet. */
  costPerMinute: number
  measured: boolean
  /** The model the next call will use. */
  model: string
}

export type VoiceSession = {
  callId: number
  secret: string
  expiresAt: number
  model: string
  remainingSeconds: number
}

/** Tools the model can call. They run on the phone, against the signed-in API. `write` ones change things and run as soon as they are called. */
export const VOICE_TOOLS = [
  {
    name: "list_waiting_cards",
    write: false,
    description: "List cards waiting for the user, most pressing first. Use to walk them through what's waiting or to find a card by topic.",
    parameters: {
      type: "object",
      properties: {
        project: { type: "string", description: "Only this project (name or id)." },
        text: { type: "string", description: "Only cards mentioning this text." },
        limit: { type: "integer", description: "Max cards, default 5." },
      },
    },
  },
  {
    name: "get_card",
    write: false,
    description: "Read one card in full: the question, why, details, choices, the agent's pick and follow-ups. `default_if_no_answer` is there only when the agent goes ahead without an answer; other cards wait.",
    parameters: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
  },
  {
    name: "answer_card",
    write: true,
    description: "Answer a card with one of its choices and/or a short text.",
    parameters: {
      type: "object",
      properties: {
        id: { type: "integer" },
        choice: { type: "string", description: "Exactly one of the card's choices." },
        text: { type: "string", description: "Free-text answer, in the user's words." }
      },
      required: ["id"],
    },
  },
  {
    name: "ask_for_more",
    write: true,
    description: "Ask the agent for more context on a card. The card goes back to the user's list until an agent answers.",
    parameters: {
      type: "object",
      properties: { id: { type: "integer" }, question: { type: "string" } },
      required: ["id", "question"],
    },
  },
  {
    name: "snooze_card",
    write: true,
    description: "Snooze a card: hide it for a while, and it comes back after the time. Use when the user says snooze, later or tomorrow.",
    parameters: {
      type: "object",
      properties: { id: { type: "integer" }, hours: { type: "number", description: "Hours from now, 1 to 336." } },
      required: ["id", "hours"],
    },
  },
  {
    name: "decline_card",
    write: true,
    description: "Decline a card: the user says no. Goes on the project's no-list, so use it only when they clearly mean no.",
    parameters: {
      type: "object",
      properties: { id: { type: "integer" }, reason: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "add_note",
    write: true,
    description: "Add a note from the user to a card, for the agent to read.",
    parameters: {
      type: "object",
      properties: { id: { type: "integer" }, body: { type: "string" } },
      required: ["id", "body"],
    },
  },
  {
    name: "list_feedback",
    write: false,
    description: "List the user's feedback threads, with how many items agents haven't seen and how many replies they haven't read.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "read_feedback",
    write: false,
    description: "Read one feedback thread: its items, their statuses and the agents' replies.",
    parameters: { type: "object", properties: { thread_id: { type: "integer" } }, required: ["thread_id"] },
  },
  {
    name: "add_feedback",
    write: true,
    description:
      "Save a feedback item from the user. It goes into the project's most recent open feedback thread, or into the thread you name. It never creates a thread. It runs at once: then say a few words and carry on.",
    parameters: {
      type: "object",
      properties: {
        body: { type: "string", description: "What the user wants to say, in their words, cleaned up lightly." },
        project: { type: "string", description: "Project name or id, when the user names one. Without it, the most recent open thread of any project." },
        thread_id: { type: "integer", description: "Only when you know the exact thread." },
      },
      required: ["body"],
    },
  },
  {
    name: "end_call",
    write: false,
    description: "Hang up when the user says goodbye or is done. Pass a one or two sentence summary of the call: what was answered, asked or noted.",
    parameters: { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] },
  },
] as const

export type VoiceToolName = (typeof VOICE_TOOLS)[number]["name"]

/** The tool list in the shape the Realtime API wants. */
export const realtimeTools = () =>
  VOICE_TOOLS.map((t) => ({ type: "function" as const, name: t.name, description: t.description, parameters: t.parameters }))
