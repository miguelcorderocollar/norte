import { DEFAULT_VOICE_MODEL } from "./voice"
// Shared between the Worker (API + MCP) and the web app.

export const KINDS = [
  { id: "direction", label: "Direction", hint: "What to build, scope, priorities" },
  { id: "architecture", label: "Architecture", hint: "Structure, data, tech choices, how something is implemented" },
  { id: "design", label: "Design & UI", hint: "Look, feel, flows, words" },
  { id: "review", label: "Review", hint: "Check something that's done" },
  { id: "ideas", label: "Ideas", hint: "Open-ended, possibilities, offers" },
  { id: "only_you", label: "Only you", hint: "Accounts, keys, money: only you can do it" },
] as const
export type Kind = (typeof KINDS)[number]["id"]
export const KIND_IDS = KINDS.map((k) => k.id) as [Kind, ...Kind[]]

/** Old kind names that older skills and agents may still send. */
export const KIND_ALIASES: Record<string, Kind> = { code: "architecture", practical: "only_you" }
/** Map an old or current kind name to a current one. Unknown values pass through. */
export function normalizeKind(kind: string): string {
  return KIND_ALIASES[kind] ?? kind
}

export const EFFORTS = [
  { id: "tap", label: "A tap", hint: "Seconds" },
  { id: "minute", label: "A minute", hint: "A short answer" },
  { id: "think", label: "Real thinking", hint: "Needs a calm moment" },
] as const
export type Effort = (typeof EFFORTS)[number]["id"]
export const EFFORT_IDS = EFFORTS.map((e) => e.id) as [Effort, ...Effort[]]

/** How much a card matters, most first. Order here is the sort order; "drop everything" is `blocking`, not a level. */
export const PRIORITIES = [
  { id: "high", label: "High", hint: "Matters most; look at it soon" },
  { id: "normal", label: "Normal", hint: "The usual" },
  { id: "low", label: "Low", hint: "Whenever there's a quiet moment" },
] as const
export type Priority = (typeof PRIORITIES)[number]["id"]
export const PRIORITY_IDS = PRIORITIES.map((p) => p.id) as [Priority, ...Priority[]]
export const DEFAULT_PRIORITY: Priority = "normal"
export const priorityLabel = (id: string) => PRIORITIES.find((p) => p.id === id)?.label ?? id

export const CARD_TYPES = ["question", "offer", "approval", "task"] as const
export type CardType = (typeof CARD_TYPES)[number]
export const TYPE_LABEL: Record<CardType, string> = { question: "Question", offer: "Offer", approval: "Approval", task: "Task" }
/** Choices a task card carries. "Done" and "Can't do" are the two outcomes; snooze is separate. */
export const TASK_DONE = "Done"
export const TASK_CANT = "Can't do"

export const CARD_STATUSES = [
  "waiting",
  "needs_info",
  "answered",
  "picked_up",
  "declined",
  "defaulted",
  "withdrawn",
] as const
export type CardStatus = (typeof CARD_STATUSES)[number]

export const STATUS_LABEL: Record<CardStatus, string> = {
  waiting: "Waiting on you",
  needs_info: "You asked for more context",
  answered: "Answered",
  picked_up: "Picked up",
  declined: "Declined",
  defaulted: "Went with default",
  withdrawn: "Withdrawn",
}

export * from "./links"
import type { Link } from "./links"

export const RELATION_KINDS = ["follows", "from_feedback", "related"] as const
export type RelationKind = (typeof RELATION_KINDS)[number]
export type RelationRef = { type: "card" | "feedback"; id: number }
/** One relation as seen from one side. `out`: this thing is the `from` side (it follows, or came from). */
export type Relation = {
  id: number
  kind: RelationKind
  direction: "out" | "in"
  other: RelationRef & {
    /** Card ask or feedback title. */
    label: string
    /** Card status, or feedback status. */
    status: string
    /** Feedback only: the thread to open. */
    threadId?: number
  }
}

/** What to call a relation, from the side that is looking. */
export function relationLabel(r: Pick<Relation, "kind" | "direction" | "other">) {
  if (r.kind === "follows") return r.direction === "out" ? "Follows" : "Next round"
  if (r.kind === "from_feedback") return r.direction === "out" ? "From feedback" : "Led to"
  return "Related"
}
export type ReplyTo = { branch?: string; thread?: string; session?: string; plan?: string }
export type AskedBy = { host?: string; machine?: string; agent?: string }
export type Answer = { choice?: string; text?: string; via: "tap" | "text" | "voice" | "call" }
/** The user asks for more context; the agent answers with add_context. */
export type Followup = { q: string; a?: string; askedAt: number; answeredAt?: number; by?: string; via?: "text" | "voice" }

export type Card = {
  id: number
  projectId: string
  projectName: string
  projectIcon: ProjectIcon | null
  projectAccent: ProjectAccent | null
  /** The project's image icon (with a `v` that changes when it does), or null: use the letter or icon. */
  projectIconUrl: string | null
  type: CardType
  ask: string
  why: string
  /** Second level of context, shown on demand. */
  details: string | null
  followups: Followup[]
  choices: string[]
  recommended: string | null
  /** What the agent plans to do without an answer. Optional: null when it didn't say. */
  defaultAction: string | null
  /** When that applies by itself. null: never (the project doesn't apply defaults, #264, or there's no plan). */
  defaultAt: number | null
  /** The project's setting now (#264). Off: a card that went with its default earlier is history, not an instruction. */
  projectAppliesDefaults: boolean
  replyTo: ReplyTo
  links: Link[]
  /** Cards and feedback this one is tied to. Filled when one card is read, empty in lists. */
  relations: Relation[]
  /** Images the agent put on the card (target `card`) and on the answer (`card_answer`). Filled when one card is read, empty in lists. */
  attachments: Attachment[]
  kind: Kind
  effort: Effort
  blocking: boolean
  priority: Priority
  askedBy: AskedBy
  status: CardStatus
  deferredUntil: number | null
  answer: Answer | null
  answeredAt: number | null
  /** Who answered or declined, when it wasn't the project's owner (a member of a shared project). Null otherwise. */
  answeredBy: string | null
  declineReason: string | null
  pickedUpAt: number | null
  pickedUpBy: string | null
  pickupNote: string | null
  createdAt: number
  updatedAt: number
}

/** What an image belongs to (#91). */
export const ATTACHMENT_TARGETS = ["feedback_item", "feedback_comment", "card", "card_answer", "card_comment"] as const
export type AttachmentTarget = (typeof ATTACHMENT_TARGETS)[number]
/** The image types Norte keeps. The phone resizes to WebP (JPEG where it can't). */
export const ATTACHMENT_TYPES = ["image/webp", "image/jpeg", "image/png", "image/gif"] as const
export type AttachmentType = (typeof ATTACHMENT_TYPES)[number]

/** An image on a note, comment, card or answer. `url` is relative (`/api/attachments/<id>`) and needs a session or an agent's token. */
export type Attachment = {
  id: string
  target: AttachmentTarget | null
  contentType: string
  size: number
  width: number | null
  height: number | null
  createdBy: "me" | "agent"
  createdByName: string | null
  createdAt: number
  url: string
}

export type CardEvent = {
  id: number
  cardId: number
  at: number
  actor: "me" | "agent" | "norte"
  actorName: string | null
  type: string
  body: string | null
  attachments?: Attachment[]
}

/**
 * What can change, for the event log (#153). `card.*` events are about a card, `note.*` about a note
 * (feedback item) and `thread.*` about a notes thread; `subjectId` is that card, note or thread.
 */
export const CHANGE_KINDS = [
  "card.created",
  "card.merged",
  "card.updated",
  "card.linked",
  "card.answered",
  "card.declined",
  "card.undone",
  "card.reopened",
  "card.deferred",
  "card.undeferred",
  "card.priority",
  "card.note",
  "card.note_removed",
  "card.needs_info",
  "card.context_added",
  "card.delivered",
  "card.picked_up",
  "card.withdrawn",
  "card.defaulted",
  "note.added",
  "note.edited",
  "note.titled",
  "note.tagged",
  "note.status",
  "note.linked",
  "note.commented",
  "note.moved",
  "note.filed",
  "note.deleted",
  "note.restored",
  "thread.created",
  "thread.updated",
  "thread.seen",
] as const
export type ChangeKind = (typeof CHANGE_KINDS)[number]

export type ChangeEvent = {
  /** The cursor: ids only grow. */
  id: number
  kind: ChangeKind
  subjectId: number
  projectId: string | null
  actor: "me" | "agent" | "norte"
  at: number
}

/**
 * `GET /api/changes?after=`: the events after the cursor, oldest first, and the cursor to send next time.
 * `reset`: the cursor was out of date (older than the pruned log) or not one of ours (newer than the newest
 * event). No events; `cursor` is the current one. Reload what you show, then follow from there.
 */
export type ChangesPage = { events: ChangeEvent[]; cursor: number; more: boolean; reset?: boolean }

export const PROJECT_STAGES = ["building", "live"] as const
export type ProjectStage = (typeof PROJECT_STAGES)[number]

/** Icons a project can pick (keys into the front end's icon map) and the accents (semantic colour tokens). */
export const PROJECT_ICONS = ["folder", "rocket", "home", "code", "globe", "database", "shopping", "book", "music", "camera", "heart", "star", "briefcase", "game", "brush", "calendar"] as const
export type ProjectIcon = (typeof PROJECT_ICONS)[number]
export const PROJECT_ACCENTS = ["brand", "chart-2", "chart-3", "chart-4", "foreground"] as const
export type ProjectAccent = (typeof PROJECT_ACCENTS)[number]

export type Project = {
  id: string
  /** The signed-in person's role (#88): the owner changes settings and shares; a member sees and answers. */
  role: "owner" | "member"
  /** Who owns it, for members (null for the owner). */
  ownerName: string | null
  name: string
  description: string | null
  repoUrl: string | null
  interrupt: boolean
  stage: ProjectStage
  /** null: show the first letter of the name. */
  icon: ProjectIcon | null
  accent: ProjectAccent | null
  /** Image icon URL (with `v`), or null. The bytes are never in this payload. */
  iconUrl: string | null
  /** When the user last uploaded or removed the image in the app. null: agents may still set one (`set_project`). */
  iconOwnerAt: number | null
  /** Markdown, optional: how autonomous agents can be here, what is a card and what is not. */
  guidelines: string | null
  /** When the user last saved stage or guidelines in the app. null: agents may still propose them (`set_project`). */
  settingsOwnerAt: number | null
  /** What agents may do without asking first. Off means: ask with a card. */
  allowMerge: boolean
  allowDeploy: boolean
  allowProdData: boolean
  allowSpend: boolean
  /** Monthly cap in dollars when spending is allowed. null: none stated. */
  spendCapUsd: number | null
  /** Cards still arrive and count, but no pushes and the project is hidden from Home. */
  muted: boolean
  /** Whether voice calls include this project's cards. */
  inCalls: boolean
  /** Agents go ahead with a card's default when nobody answers. Off: cards wait until they're answered (#264). */
  applyDefaults: boolean
  /** Days before a card's default applies, when it does. null: the global default. */
  defaultWaitDays: number | null
  /** When it was archived. null: active. Archived projects are hidden and refuse new cards. */
  archivedAt: number | null
  createdAt: number
  lastActivityAt: number
  /** Old slugs (#255), newest first. They still reach the project until the owner removes them. */
  aliases: string[]
  /** Everything waiting for the user here: decisions and tasks. */
  waiting: number
  /** Of `waiting`, how many are tasks. */
  tasks: number
  /** Notes not finished with yet (new, seen or in progress), across the project's threads. */
  openNotes: number
  answered: number
  total: number
}

export const FEEDBACK_STATUSES = ["new", "seen", "in_progress", "addressed", "wont_do"] as const
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number]
export const FEEDBACK_STATUS_LABEL: Record<FeedbackStatus, string> = {
  new: "New",
  seen: "Seen",
  in_progress: "In progress",
  addressed: "Addressed",
  wont_do: "Won't do",
}

export type FeedbackComment = {
  id: number
  itemId: number
  author: "me" | "agent"
  authorName: string | null
  body: string
  seenByAgentAt: number | null
  seenByMeAt: number | null
  createdAt: number
  attachments: Attachment[]
}

/** What a note is: one tag at most. Jev picks it, the user can change or clear it. */
export const NOTE_TAGS = ["bug", "idea", "ui", "task", "question"] as const
export type NoteTag = (typeof NOTE_TAGS)[number]
export const isNoteTag = (v: unknown): v is NoteTag => typeof v === "string" && (NOTE_TAGS as readonly string[]).includes(v)
export const NOTE_TAG_LABEL: Record<NoteTag, string> = { bug: "Bug", idea: "Idea", ui: "UI", task: "Task", question: "Question" }

export type FeedbackItem = {
  id: number
  threadId: number
  author: "me" | "agent"
  authorName: string | null
  body: string
  /** Short title: first words at once, then a model title; "manual" once the user edits it. */
  title: string
  titleSource: "fallback" | "auto" | "manual"
  /** Null when untagged. "manual" always wins over "auto". */
  tag: NoteTag | null
  tagSource: "auto" | "manual" | null
  status: FeedbackStatus
  /** A quick note whose project is still being worked out ("Filing…"). */
  filing: boolean
  seenByAgentAt: number | null
  seenByMeAt: number | null
  createdAt: number
  updatedAt: number
  /** The page a shared note came from. The note's text is as it was sent. */
  sourceUrl?: string | null
  sourceTitle?: string | null
  comments: FeedbackComment[]
  links: Link[]
  relations: Relation[]
  attachments: Attachment[]
  /** The agent's latest note on a status change: one muted line, not a comment. */
  statusNote: string | null
  statusNoteAt: number | null
}

export type FeedbackThread = {
  id: number
  projectId: string | null
  projectName: string | null
  title: string
  description: string | null
  status: "open" | "closed"
  /** The Inbox: where quick notes wait until they are filed, and stay if no project fits. */
  isInbox: boolean
  /** The project's General thread: made with the project, where quick notes for it land. */
  isGeneral: boolean
  createdAt: number
  updatedAt: number
  itemCount: number
  doneCount: number // addressed or won't do
  inProgressCount: number
  addressedWeekCount: number // addressed in the last 7 days
  unseenByAgent: number // items + comments from me an agent hasn't seen
  unseenByMe: number // agent replies/status changes I haven't seen
}

export type TimeWindow = { start: string; end: string; days: number[] } // "18:00", 0 = Sunday

export type Settings = {
  timezone: string
  notifyMode: "digest" | "hourly" | "every" | "off"
  digestTimes: string[]
  windows: TimeWindow[] // empty = any time (outside quiet hours)
  quietHours: { start: string; end: string } | null
  interruptBlocking: boolean
  defaultExpiryDays: number
  transcriptionModel: string
  transcriptionLanguage: string // "" = auto
  /** Voice calls (#15). */
  voiceEnabled: boolean
  voiceName: string
  voiceDailyMinutes: number
  /** Realtime model for calls: one of VOICE_MODELS (#50). */
  voiceModel: string
  /** After you handle a card, go straight to the next waiting one. */
  autoAdvance: boolean
  /** The one-time "we moved you on" explanation has been shown. */
  autoAdvanceNoticeSeen: boolean
  /** In Focus on touch: swipe left to skip, right to snooze. */
  swipeGestures: boolean
  /** The one-time swipe hint has been shown. */
  swipeHintSeen: boolean
  /** Short sounds when something is sent, answered or snoozed. */
  sounds: boolean
  /** Short vibrations on swipes, answers and snoozes. Android only: iOS Safari has no vibration. */
  haptics: boolean
  /** Slide the cards, or cross-fade only. "system" follows the phone. */
  motion: "system" | "reduced" | "full"
  /** The welcome tour has been shown once (#200). Settings → Welcome tour opens it again. */
  welcomeSeen: boolean
}

/**
 * Transcription models Norte offers (OpenRouter ids). `perHour` is USD per hour of audio.
 * Sources, checked 2026-12-13: openrouter.ai/openai/<model> (per-second prices x 3600) and
 * Turbo is from billed usage (a 3.6 s note cost $0.0000402 on 2026-12-13): its listed price was lower than what OpenRouter charged.
 * developers.openai.com/api/docs/pricing (gpt-4o-* estimated per-minute prices x 60).
 */
export const TRANSCRIPTION_MODELS = [
  { id: "openai/whisper-large-v3-turbo", label: "Whisper Large v3 Turbo", note: "Fast. The default.", perHour: 0.04 },
  { id: "openai/whisper-large-v3", label: "Whisper Large v3", note: "A little more accurate.", perHour: 0.0288 },
  { id: "openai/gpt-4o-mini-transcribe", label: "GPT-4o mini Transcribe", note: "Better with accents and noise.", perHour: 0.18 },
  { id: "openai/gpt-4o-transcribe", label: "GPT-4o Transcribe", note: "Most accurate.", perHour: 0.36 },
] as const
export const isTranscriptionModel = (id: unknown): boolean => TRANSCRIPTION_MODELS.some((m) => m.id === id)
export const formatPerHour = (n: number) => `$${n >= 0.1 ? n.toFixed(2) : parseFloat(n.toFixed(4))}/hour`

export const DEFAULT_SETTINGS: Settings = {
  timezone: "Europe/Madrid",
  notifyMode: "digest",
  digestTimes: ["09:00", "19:00"],
  windows: [],
  quietHours: { start: "23:00", end: "08:00" },
  interruptBlocking: true,
  defaultExpiryDays: 7,
  transcriptionModel: "openai/whisper-large-v3-turbo",
  transcriptionLanguage: "",
  voiceEnabled: true,
  voiceName: "marin",
  voiceDailyMinutes: 30,
  voiceModel: DEFAULT_VOICE_MODEL,
  autoAdvance: true,
  autoAdvanceNoticeSeen: false,
  swipeGestures: true,
  swipeHintSeen: false,
  sounds: true,
  haptics: true,
  motion: "system",
  welcomeSeen: false,
}

export type HomeSummary = {
  /** Decisions waiting (questions, offers, approvals). Tasks are counted apart. */
  waiting: number
  /** Tasks waiting for the user, not snoozed. */
  tasks: number
  /** Of `blocking`, how many are tasks (they open in the Tasks tab, not Focus). */
  blockingTasks: number
  quick: number
  blocking: number
  answeredNotPickedUp: number
  projects: { id: string; name: string; waiting: number; lastActivityAt: number; icon: ProjectIcon | null; accent: ProjectAccent | null; iconUrl: string | null }[]
  kinds: { kind: Kind; waiting: number }[]
  feedbackUnseenByMe: number
}

export function kindLabel(kind: string) {
  return KINDS.find((k) => k.id === kind)?.label ?? kind
}
export function effortLabel(effort: string) {
  return EFFORTS.find((e) => e.id === effort)?.label ?? effort
}

/** Words for a count, for spoken or running text (the call screen). Lists and tiles show the number itself. */
export function softCount(n: number) {
  if (n <= 0) return "nothing waiting"
  if (n === 1) return "one waiting"
  if (n <= 3) return "a couple waiting"
  if (n <= 7) return "a few waiting"
  return "plenty waiting"
}

// ---------- search ----------

export const SEARCH_TYPES = ["project", "card", "feedback"] as const
export type SearchType = (typeof SEARCH_TYPES)[number]
/** Wrap each matched word in titles and snippets. Split on these to highlight. */
export const MARK_OPEN = "\u0002"
export const MARK_CLOSE = "\u0003"

export type SearchHit = {
  type: SearchType
  /** What matched: a feedback hit is a thread, one of its items, or a comment on an item. */
  kind: "project" | "card" | "thread" | "item" | "comment"
  /** Project slug, card id, thread id, item id or comment id, by `kind`. */
  id: string | number
  /** Card ask, project name or thread title. Matched words are wrapped in MARK_OPEN/MARK_CLOSE. */
  title: string
  /** A short stretch of text around the match, marked the same way. */
  snippet: string
  projectId: string | null
  projectName: string | null
  /** Card status, thread status (open/closed) or feedback item status. Projects have none. */
  status: string | null
  threadId: number | null
  itemId: number | null
  updatedAt: number
  /** A note's tag (bug, idea, …), and the page it was shared from (#157). */
  tag?: string | null
  sourceUrl?: string | null
  sourceTitle?: string | null
}

export type SearchResults = {
  q: string
  /** Best matches first within each group. */
  projects: SearchHit[]
  cards: SearchHit[]
  feedback: SearchHit[]
}

// ---------- MCP sign-in (OAuth) scopes (#85) ----------

export const MCP_SCOPES = [
  { id: "read", label: "Read cards", hint: "See your cards, answers, projects and search them." },
  { id: "write", label: "Ask and act on cards", hint: "Ask you things, acknowledge answers, link work, and change or withdraw its own cards." },
  { id: "feedback", label: "Feedback threads", hint: "Read your feedback threads, reply, and mark items seen or addressed." },
] as const
export type McpScope = (typeof MCP_SCOPES)[number]["id"]
export const MCP_SCOPE_IDS = MCP_SCOPES.map((s) => s.id) as McpScope[]

/** Which scope each MCP tool needs. A tool missing here refuses to register, so a new tool can't ship unprotected. A list: any one of them is enough. */
export const TOOL_SCOPE: Record<string, McpScope | McpScope[]> = {
  check: "read",
  get_card: "read",
  list_cards: "read",
  search: "read",
  decisions: "read",
  projects: "read",
  ask: "write",
  ack: "write",
  link: "write",
  update_card: "write",
  add_context: "write",
  withdraw: "write",
  reopen: "write",
  set_project: "write",
  feedback_threads: "feedback",
  feedback_read: "feedback",
  feedback_reply: "feedback",
  feedback_status: "feedback",
  feedback_update: "feedback",
  get_attachment: "read",
  upload_link: ["write", "feedback"],
}

/** One app connected with OAuth, as Settings shows it. */
export type Connection = {
  /** The OAuth client id: pass it to DELETE /api/connections/:id. */
  id: string
  name: string
  uri: string | null
  scopes: string[]
  connectedAt: number
  lastUsedAt: number | null
}

/** An app names itself, so what we show of it is cut short. */
export const shortAppName = (name: string, max = 60) => (name.length > max ? `${name.slice(0, max - 1).trimEnd()}…` : name)

// ---------- people (#88) ----------

/** Someone who has signed in, as the admin sees them in Settings → People. */
export type Person = {
  userId: string
  name: string
  email: string
  image: string | null
  joinedAt: number
  admin: boolean
  you: boolean
  /** On the ALLOWED_EMAILS list in the Worker config: removing them here doesn't stop them signing in again. */
  onAllowList: boolean
}

/** What the admin sees on top of a person in Settings → People and Usage (#192). */
export type PersonDetail = Person & {
  /** The original owner: everything from before #88 is theirs, and they can't be removed. */
  owner: boolean
  /** Their latest sign-in session activity (sessions refresh about once a day). Null when signed out everywhere. */
  lastActiveAt: number | null
  /** Projects they can see: their own first, then the ones shared with them. Archived ones are left out. */
  projects: { id: string; name: string; role: "owner" | "member" }[]
  usage: PersonUsage
}

/** Today's use of the admin's keys by one person (#192). Calls count from the admin's midnight, model uses by UTC day. */
export type PersonUsage = {
  callSeconds: number
  /** Their daily call limit in minutes, and whether calls are on for them. */
  callCapMinutes: number
  callsOn: boolean
  modelCalls: number
  /** Model uses allowed a day; null for the admin (no limit). */
  modelCap: number | null
}

/** The signed-in person's own profile (Settings → Profile, #192). */
export type Profile = {
  name: string
  email: string | null
  image: string | null
  admin: boolean
  /** The original owner (see PersonDetail). */
  owner: boolean
  /** How they can sign in: GitHub (a linked account) and an email link (their email is invited or on the allow-list). */
  signIn: ("github" | "email")[]
  githubLogin: string | null
  joinedAt: number | null
}

/** An invite from the admin: an email (magic link) or a GitHub login. */
export type Invite = { id: number; email: string | null; github: string | null; createdAt: number; acceptedAt: number | null }

/** Someone on a project: its owner or a member it's shared with. */
export type Member = { person: string; role: "owner" | "member"; name: string; email: string | null; image: string | null; you: boolean }
