import { useState } from "react"
import { keepPreviousData, onlineManager, useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey, type UseMutationResult } from "@tanstack/react-query"
import type { Answer, Card, CardEvent, FeedbackItem, FeedbackStatus, FeedbackThread, HomeSummary, NoteTag, Priority, Profile, Project, ProjectAccent, ProjectIcon, ProjectStage, Relation, RelationRef, SearchResults, SearchType, Settings } from "@shared/model"
import { useNavigate } from "react-router"
import { toast } from "@/components/ui/toast"
import { track, type EventName, type Props } from "./analytics"
import { clearDraft, setDraft, type Draft } from "./drafts"
import { devSignedOut } from "./entry"
import { transcribeNote, VoiceFailed, type VoiceNote } from "./voice-note"
import type { VoiceCall, VoiceUsageToday } from "@shared/voice"
import type { Stats } from "@shared/stats"
import { localAttachment, photoText, uploadImages, type PendingImage } from "./attachments"

/** Searching starts at this many characters: one letter matches too much to help. */
export const MIN_SEARCH_CHARS = 2

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/**
 * A phone can say "online" with no connection (a train tunnel, bad wifi). When a request can't reach the server,
 * treat the app as offline so the next taps wait in the queue, and check every few seconds for the way back.
 */
let probing = false
let probeTimer: ReturnType<typeof setInterval> | undefined
const reconnected = new Set<() => void>()
/** Called when the way back is found (the probe got through), so waiting sends can go out. */
export const onReconnect = (cb: () => void) => void reconnected.add(cb)

function probe() {
  fetch("/api/signin-options", { cache: "no-store" })
    .then(() => {
      clearInterval(probeTimer)
      probing = false
      onlineManager.setOnline(navigator.onLine)
      reconnected.forEach((cb) => cb())
    })
    .catch(() => {})
}
/** Check now, e.g. when the app comes back to the front. */
export const probeNow = () => {
  if (probing) probe()
}

function wentOffline() {
  onlineManager.setOnline(false)
  if (probing) return
  probing = true
  // No point waking the radio while the app is in the background.
  probeTimer = setInterval(() => {
    if (!document.hidden) probe()
  }, 4000)
}

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {}
  const res = await fetch(`/api${path}`, {
    ...rest,
    headers: {
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...rest.headers,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  }).catch((e) => {
    if (e instanceof TypeError) wentOffline()
    throw e
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string } | null)?.error ?? res.statusText)
  return data as T
}

export type Me = {
  user: { name: string; email: string; image: string | null } | null
  dev: boolean
  push: { configured: boolean; publicKey: string | null; devices: number }
  transcription: boolean
  voiceCalls: boolean
  /** Uploads are on (#91). Off: no photo button; images already sent still show. */
  attachments: boolean
  /** Only the admin can pick the Full call model (#167). */
  isAdmin: boolean
}

/** Image storage and upload caps (#91). Totals are the admin's only (null for others). */
export type Storage = { enabled: boolean; storedBytes: number | null; capBytes: number; monthUploads: number | null; monthCap: number; dayUploads: number; dayCap: number }
export const useStorage = () => useQuery({ queryKey: ["storage"], queryFn: () => api<Storage>("/storage"), staleTime: 60_000 })

/** Your own profile (Settings → Profile, #192). */
export const useProfile = () => useQuery({ queryKey: ["profile"], queryFn: () => api<Profile>("/profile"), staleTime: 60_000 })

export type CardQuery = {
  status?: string[]
  project?: string
  kind?: string[]
  effort?: string[]
  /** Only these card types, or everything but these (Focus leaves tasks out). */
  type?: string[]
  excludeType?: string[]
  q?: string
  order?: "focus" | "recent" | "random"
  blocking?: boolean
  priority?: string[]
  deferred?: boolean
  limit?: number
}

export function qs(q: CardQuery) {
  const p = new URLSearchParams()
  if (q.status?.length) p.set("status", q.status.join(","))
  if (q.project) p.set("project", q.project)
  if (q.kind?.length) p.set("kind", q.kind.join(","))
  if (q.effort?.length) p.set("effort", q.effort.join(","))
  if (q.type?.length) p.set("type", q.type.join(","))
  if (q.excludeType?.length) p.set("excludeType", q.excludeType.join(","))
  if (q.q) p.set("q", q.q)
  if (q.order) p.set("order", q.order)
  if (q.blocking) p.set("blocking", "1")
  if (q.priority?.length) p.set("priority", q.priority.join(","))
  if (q.deferred) p.set("deferred", "1")
  if (q.limit) p.set("limit", String(q.limit))
  return p.toString()
}

export const useMe = () =>
  useQuery({
    queryKey: ["me"],
    queryFn: () => {
      if (devSignedOut()) throw new ApiError(401, "Signed out (dev switch).")
      return api<Me>("/me")
    },
    staleTime: 60_000,
    retry: (n, e) => !(e instanceof ApiError && e.status === 401) && n < 1,
  })
export const useHome = () => useQuery({ queryKey: ["home"], queryFn: () => api<HomeSummary>("/home") })
export const useCards = (q: CardQuery, opts?: { enabled?: boolean }) =>
  useQuery({
    queryKey: ["cards", q],
    queryFn: () => api<Card[]>(`/cards?${qs(q)}`),
    ...opts,
  })
const fetchCard = (id: number) => api<{ card: Card; events: CardEvent[] }>(`/cards/${id}`)

/** The card as the lists already hold it, so its page can open at once while the history loads. */
export function cardFromLists(qc: QueryClient, id: number): Card | undefined {
  for (const [, list] of qc.getQueriesData<Card[]>({ queryKey: ["cards"] })) {
    const c = list?.find((x) => x.id === id)
    if (c) return c
  }
}

export const useCard = (id: number) => {
  const qc = useQueryClient()
  return useQuery({
    queryKey: ["card", id],
    queryFn: () => fetchCard(id),
    placeholderData: () => {
      const card = cardFromLists(qc, id)
      return card ? { card, events: [] } : undefined
    },
  })
}

/** Warm a card's page on mouse hover (not on touch: a flick would fetch every row; the list already holds the card) so opening it needs no wait. */
export function usePrefetchCard() {
  const qc = useQueryClient()
  return (id: number) => void qc.prefetchQuery({ queryKey: ["card", id], queryFn: () => fetchCard(id), staleTime: 30_000 })
}
export const useProjects = (enabled = true) =>
  useQuery({
    queryKey: ["projects"],
    queryFn: () => api<Project[]>("/projects"),
    enabled,
  })
/** Active and archived projects, for the Projects page. */
export const useAllProjects = () =>
  useQuery({
    queryKey: ["projects", "all"],
    queryFn: () => api<Project[]>("/projects?archived=1"),
  })
export const useProject = (id: string) =>
  useQuery({
    queryKey: ["project", id],
    queryFn: () => api<Project>(`/projects/${id}`),
  })
export const useThreads = (project?: string) =>
  useQuery({
    queryKey: ["threads", project ?? null],
    queryFn: () => api<FeedbackThread[]>(`/feedback${project ? `?project=${project}` : ""}`),
  })
export const useThread = (id: number) =>
  useQuery({
    queryKey: ["thread", id],
    queryFn: () => api<{ thread: FeedbackThread; items: FeedbackItem[] }>(`/feedback/${id}`),
    // A model title fills in a few seconds after a note is added: look again until none is waiting (or it's been a while).
    refetchInterval: (q) => {
      const waiting = q.state.data?.items.some((i) => i.id > 0 && (i.filing || (i.titleSource === "fallback" && Date.now() - i.createdAt < 120_000)))
      return waiting ? 3000 : false
    },
  })
/** Search as you type. The caller debounces; results are cached per query and the last ones stay up while the next load. */
export const useSearch = (q: string, opts?: { type?: SearchType[]; limit?: number }) => {
  const query = q.trim()
  const p = new URLSearchParams({ q: query })
  if (opts?.type?.length) p.set("type", opts.type.join(","))
  if (opts?.limit) p.set("limit", String(opts.limit))
  return useQuery({
    queryKey: ["search", p.toString()],
    queryFn: () => api<SearchResults>(`/search?${p}`),
    enabled: query.length >= MIN_SEARCH_CHARS,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })
}
export const useSettings = () =>
  useQuery({
    queryKey: ["settings"],
    queryFn: () => api<Settings>("/settings"),
  })
export const useStats = (weeks: number) =>
  useQuery({ queryKey: ["stats", weeks], queryFn: () => api<Stats>(`/stats?weeks=${weeks}`), staleTime: 30_000, placeholderData: keepPreviousData })
export const useVoiceUsage = () => useQuery({ queryKey: ["voice", "usage"], queryFn: () => api<VoiceUsageToday>("/voice/usage"), staleTime: 5_000 })
export const useVoiceCalls = (limit = 20) => useQuery({ queryKey: ["voice", "calls", limit], queryFn: () => api<VoiceCall[]>(`/voice/calls?limit=${limit}`) })

// ---------- optimistic mutations ----------
//
// Every action updates the screen at once, then syncs in the background.
// The pattern is TanStack Query's "optimistic updates via the cache":
//   onMutate  - cancel in-flight fetches, snapshot what we're about to touch, apply the change
//   onError   - put the snapshot back and say what happened
//   onSettled - refetch, so the server stays the source of truth
// https://tanstack.com/query/v5/docs/framework/react/guides/optimistic-updates

/** Variables of actions tapped while offline: they are sent as replays, so the server can refuse them if the card was decided meanwhile. */
const queuedOffline = new WeakSet<object>()

type Snapshot = [QueryKey, unknown][]
type Undo = (qc: QueryClient) => void

type OptimisticOptions<V, R> = {
  /** Set for actions that survive a reload while offline (see lib/offline.ts). */
  mutationKey?: QueryKey
  /** Run in order with other sends in this scope, without being saved for a reload. Keyed mutations use "card-actions". */
  scope?: string
  mutationFn: (v: V) => Promise<R>
  /** Query-key prefixes this action changes. Without `apply` returning its own undo, they are snapshotted and restored on failure. */
  touches: QueryKey[] | ((v: V) => QueryKey[])
  /** Apply the expected result to the cache. May return a precise undo (so a failure only reverts this action's own change). */
  apply: (qc: QueryClient, v: V) => void | Undo
  /** Toast title when the server says no. */
  failTitle: string
  /** Prefixes to refetch afterwards. Default: what the action touches. */
  refresh?: QueryKey[] | ((v: V) => QueryKey[])
  /** `v` has the transcript filled in; `sent` is what `apply` saw (same object for non-voice sends). */
  onFail?: (e: Error, v: V, sent: V) => void
  onOk?: (v: V) => void
  /** A button on the failure toast, e.g. "Open". */
  failAction?: (v: V) => { label: string; onClick: () => void } | undefined
  /** Gets a request id the server files the write under once, however often it is sent (see worker/once.ts). */
  idempotent?: boolean
  /** For variables that can carry a `voice` note: put the real transcript where the placeholder text is. The server write waits for it. */
  fill?: (v: V, text: string) => V
}

const keysOf = <V>(k: QueryKey[] | ((v: V) => QueryKey[]), v: V) => (typeof k === "function" ? k(v) : k)

/** One helper for every mutation, so each is optimistic with rollback in the same way. */
export function useOptimistic<V, R = unknown>(o: OptimisticOptions<V, R>) {
  const qc = useQueryClient()
  // Variables after a voice note's transcript was filled in, so failure handlers see the real text, not the placeholder.
  const [filled] = useState(() => new WeakMap<object, V>())
  // A voice note waits for its transcript inside the mutation, so it must not hold the serial queue that card actions
  // and saved sends share: it gets its own, unscoped and unsaved copy (the recording can't be replayed after a reload).
  const useVariant = (queued: boolean): UseMutationResult<R, Error, V, { undo: Undo }> => useMutation<R, Error, V, { undo: Undo }>({
    mutationKey: queued ? o.mutationKey : undefined,
    scope: queued && o.mutationKey ? { id: "card-actions" } : queued && o.scope ? { id: o.scope } : undefined,
    mutationFn: async (v) => {
      // Images upload first (in parallel), then the write names their ids. A failed upload fails the send, and it rolls back.
      let x = v
      const images = (v as { images?: PendingImage[]; attachments?: string[] }).images
      if (images?.length && !(v as { attachments?: string[] }).attachments) {
        x = { ...x, attachments: await uploadImages(images) }
        filled.set(v as object, x)
      }
      const voice = (x as { voice?: VoiceNote }).voice
      if (!voice || !o.fill) return o.mutationFn(x)
      let text: string
      try {
        text = await voice.text
      } catch (e) {
        throw new VoiceFailed((e as Error).message)
      }
      const f = o.fill(x, text)
      filled.set(v as object, f)
      return o.mutationFn(f)
    },
    onMutate: async (v) => {
      if (o.idempotent) (v as { clientId?: string }).clientId ??= crypto.randomUUID()
      if (o.mutationKey && !onlineManager.isOnline()) queuedOffline.add(v as object)
      const touches = keysOf(o.touches, v)
      await Promise.all(touches.map((queryKey) => qc.cancelQueries({ queryKey })))
      const snapshot: Snapshot = touches.flatMap((queryKey) => qc.getQueriesData({ queryKey }))
      const undo = o.apply(qc, v)
      return {
        undo:
          undo ??
          ((c) => {
            for (const [key, data] of snapshot) c.setQueryData(key, data)
          }),
      }
    },
    onSuccess: (_d, v) => o.onOk?.(v),
    onError: (e, sent, ctx) => {
      ctx?.undo(qc)
      const voice = (sent as { voice?: VoiceNote }).voice
      if (e instanceof VoiceFailed && voice) {
        // The note never left: keep the audio and offer another go. Stays until dealt with.
        toast.add({
          title: "Couldn't turn your voice note into text",
          description: `${e.message.replace(/\.?$/, ".")} Your recording is kept.`,
          type: "error",
          timeout: 0,
          actionProps: { children: "Retry", onClick: () => send.mutate({ ...sent, voice: transcribeNote(voice.blob, voice.prefix) }) },
        })
        return
      }
      const v = filled.get(sent as object) ?? sent
      const images = (sent as { images?: PendingImage[] }).images?.length
      // The transcript is in but the write failed: unless the action has its own way back, offer a resend of the text so it isn't lost.
      // Images are kept in memory too: Retry sends them again (already uploaded ones aren't uploaded twice).
      const action = o.failAction?.(v) ?? (voice || images ? { label: "Retry", onClick: () => send.mutate({ ...v, voice: undefined }) } : undefined)
      toast.add({
        title: o.failTitle,
        description: e.message,
        type: "error",
        ...(action?.label === "Retry" && { timeout: 0 }),
        ...(action && { actionProps: { children: action.label, onClick: action.onClick } }),
      })
      o.onFail?.(e, v, sent)
    },
    onSettled: (_d, _e, v) => Promise.all(keysOf(o.refresh ?? o.touches, v).map((queryKey) => qc.invalidateQueries({ queryKey }))),
  })
  const m = useVariant(true)
  const mv = useVariant(false)
  // Voice notes and images can't be saved for a replay after a reload, so they take the unsaved variant.
  const pick = (v: V) => ((v as { voice?: unknown }).voice || (v as { images?: unknown[] }).images?.length ? mv : m)
  const send = {
    mutate: (v: V, opts?: Parameters<typeof m.mutate>[1]) => pick(v).mutate(v, opts),
    mutateAsync: (v: V, opts?: Parameters<typeof m.mutateAsync>[1]) => pick(v).mutateAsync(v, opts),
  }
  return { ...m, ...send }
}

let tempId = -1
const nextTempId = () => tempId--

const cardKeys = (id: number): QueryKey[] => [["cards"], ["card", id], ["home"], ["projects"], ["project"]]

/** Does a card still belong in a list that was fetched with these filters? Mirrors the server. */
function belongs(card: Card, q: CardQuery) {
  if (q.status?.length && !q.status.includes(card.status)) return false
  if (q.priority?.length && !q.priority.includes(card.priority)) return false
  if (q.type?.length && !q.type.includes(card.type)) return false
  if (q.excludeType?.includes(card.type)) return false
  if (!q.deferred && card.deferredUntil && card.deferredUntil > Date.now()) return false
  return true
}

/** Change one card everywhere it's shown: its page, every list (leaving the ones it no longer fits), the home counts. */
function patchCard(qc: QueryClient, id: number, fn: (c: Card) => Card, event?: Pick<CardEvent, "type" | "body" | "attachments">): Undo {
  let before: Card | undefined
  let after: Card | undefined
  let eventId: number | undefined
  const inLists: [QueryKey, number][] = []
  qc.setQueriesData<{ card: Card; events: CardEvent[] }>({ queryKey: ["card", id] }, (d) => {
    if (!d) return d
    before = d.card
    after = fn(d.card)
    eventId = event ? nextTempId() : undefined
    const events = event
      ? [
          ...d.events,
          {
            id: eventId!,
            cardId: id,
            at: Date.now(),
            actor: "me" as const,
            actorName: null,
            ...event,
          },
        ]
      : d.events
    return { card: after, events }
  })
  for (const [key, list] of qc.getQueriesData<Card[]>({
    queryKey: ["cards"],
  })) {
    const index = list?.findIndex((c) => c.id === id) ?? -1
    if (index < 0) continue
    inLists.push([key, index])
    const q = (key[1] ?? {}) as CardQuery
    qc.setQueryData<Card[]>(
      key,
      list!.flatMap((c) => {
        if (c.id !== id) return [c]
        before ??= c
        const next = fn(c)
        after ??= next
        return belongs(next, q) ? [next] : []
      })
    )
  }
  // Home counts: a card that stops waiting (or goes to sleep) is one fewer waiting.
  if (before && after) {
    const was = before.status === "waiting" && !(before.deferredUntil && before.deferredUntil > Date.now())
    const is = after.status === "waiting" && !(after.deferredUntil && after.deferredUntil > Date.now())
    if (was && !is && before.type === "task") {
      const b = before.blocking ? 1 : 0
      qc.setQueryData<HomeSummary>(
        ["home"],
        (h) => h && { ...h, tasks: Math.max(0, h.tasks - 1), blocking: Math.max(0, h.blocking - b), blockingTasks: Math.max(0, h.blockingTasks - b) },
      )
    } else if (was && !is) {
      const c = before
      qc.setQueryData<HomeSummary>(
        ["home"],
        (h) =>
          h && {
            ...h,
            waiting: Math.max(0, h.waiting - 1),
            quick: Math.max(0, h.quick - (c.effort === "tap" ? 1 : 0)),
            blocking: Math.max(0, h.blocking - (c.blocking ? 1 : 0)),
            projects: h.projects.map((p) => (p.id === c.projectId ? { ...p, waiting: Math.max(0, p.waiting - 1) } : p)),
            kinds: h.kinds.map((k) => (k.kind === c.kind ? { ...k, waiting: Math.max(0, k.waiting - 1) } : k)).filter((k) => k.waiting > 0),
            answeredNotPickedUp: h.answeredNotPickedUp + (after!.status === "answered" ? 1 : 0),
          }
      )
    }
  }

  // Undo touches only this card: other actions that landed meanwhile keep their results.
  return (c) => {
    if (!before) return
    const original = before
    c.setQueryData<{ card: Card; events: CardEvent[] }>(["card", id], (d) => d && { card: original, events: d.events.filter((e) => e.id !== eventId) })
    for (const [key, index] of inLists) {
      c.setQueryData<Card[]>(key, (list) => {
        if (!list) return list
        if (list.some((x) => x.id === id)) return list.map((x) => (x.id === id ? original : x))
        const next = [...list]
        next.splice(Math.min(index, next.length), 0, original)
        return next
      })
    }
    c.invalidateQueries({ queryKey: ["home"] })
  }
}

const CARD_EVENTS: Record<string, EventName> = { answer: "card_answer", decline: "card_decline", defer: "card_snooze", "more-info": "card_more_info", priority: "card_priority", note: "card_note" }

/** A replayed action says so: the server answers 409 if the card was decided in the meantime. */
export const withReplay = (body: unknown, replay: boolean) => (replay && body && typeof body === "object" ? { ...body, replay: true } : body)

/** What each card action sends. Shared with the offline queue, which replays them after a reload. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const CARD_BODIES: Record<string, (v: any) => unknown> = {
  answer: (v) => (v.attachments?.length ? { ...v.answer, attachments: v.attachments } : v.answer),
  decline: (v) => ({ reason: v.reason }),
  defer: (v) => ({ until: v.until }),
  "more-info": (v) => ({ question: v.question, via: v.via }),
  priority: (v) => ({ priority: v.priority }),
  note: (v) => ({ body: v.body, clientId: v.clientId, attachments: v.attachments }),
}

/** Notes and status changes that wait offline the same way, replayed by lib/offline.ts after a reload. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const FEEDBACK_SENDS: Record<string, (v: any) => Promise<unknown>> = {
  addItem: async (v: { threadId: number; body: string; clientId?: string; tempId?: number; attachments?: string[] }) => {
    const r = await api<{ itemId: number }>(`/feedback/${v.threadId}/items`, { method: "POST", json: { body: v.body, clientId: v.clientId, attachments: v.attachments } })
    if (v.tempId) realIds.set(v.tempId, r.itemId)
    return r
  },
  comment: (v: { itemId: number; body: string; clientId?: string; attachments?: string[] }) => {
    const id = realId(v.itemId)
    return id ? api(`/feedback/items/${id}/comments`, { method: "POST", json: { body: v.body, clientId: v.clientId, attachments: v.attachments } }) : Promise.reject(unsaved())
  },
  updateItem: (v: { id: number }) => {
    const id = realId(v.id)
    return id ? api(`/feedback/items/${id}`, { method: "PATCH", json: { ...v, id } }) : Promise.reject(unsaved())
  },
}

/** A note added offline has a temporary id on the phone; once it is sent, later sends about it use the real one. */
const realIds = new Map<number, number>()
const realId = (id: number) => (id > 0 ? id : realIds.get(id))
const unsaved = () => new ApiError(404, "The note it belongs to wasn't saved.")

const startedAt = new WeakMap<object, number>()
const succeededAt = new Map<number, number>()

function useCardMutation<V extends { id: number; images?: PendingImage[] }>(
  failTitle: string,
  path: string,
  body: (v: V) => unknown,
  patch: (c: Card, v: V) => Card,
  event?: (v: V) => Pick<CardEvent, "type" | "body" | "attachments">,
  draft?: (v: V) => Draft | undefined,
  fill?: (v: V, text: string) => V,
  props?: (v: V) => Props
) {
  const navigate = useNavigate()
  return useOptimistic<V, Card>({
    failTitle,
    mutationKey: ["card", path],
    idempotent: path === "note",
    touches: (v) => cardKeys(v.id),
    fill,
    mutationFn: (v) => api<Card>(`/cards/${v.id}/${path}`, { method: "POST", json: withReplay(body(v), queuedOffline.has(v)) }),
    apply: (qc, v) => {
      startedAt.set(v, Date.now())
      track(CARD_EVENTS[path], { cardId: v.id, ...props?.(v) })
      return patchCard(qc, v.id, (c) => patch(c, v), event?.(v))
    },
    // A success clears the card's draft, wherever it was sent from, so a stale one never refills the box.
    onOk: (v) => {
      if (path !== "note") succeededAt.set(v.id, Date.now())
      clearDraft(v.id)
    },
    // Don't pull you back: keep what you typed for this card, send it to the back of the queue, and offer a way to it.
    // Unless a later send for the same card already went through: then the failed one is moot.
    onFail: (_e, v, sent) => {
      if ((succeededAt.get(v.id) ?? 0) < (startedAt.get(sent) ?? 0)) setDraft(v.id, draft?.(v) ?? {}, path !== "note")
    },
    failAction: (v) => path === "note" && v.images?.length ? undefined : { label: "Open", onClick: () => navigate(`/cards/${v.id}`) },
  })
}

export function useCardActions() {
  return {
    answer: useCardMutation<{ id: number; answer: Answer; voice?: VoiceNote; images?: PendingImage[]; attachments?: string[] }>(
      "Your answer didn't go through",
      "answer",
      CARD_BODIES["answer"],
      (c, v) => ({
        ...c,
        status: "answered",
        answer: v.answer,
        // A new answer replaces the old one's images.
        attachments: [...(c.attachments ?? []).filter((a) => a.target !== "card_answer"), ...(v.images ?? []).map((i) => localAttachment(i, "card_answer"))],
        answeredAt: Date.now(),
        declineReason: null,
        deferredUntil: null,
      }),
      (v) => ({
        type: "answered",
        body: [v.answer.choice && `Chose: ${v.answer.choice}`, v.answer.text].filter(Boolean).join("\n"),
      }),
      (v) => ({ mode: "reply", picked: v.answer.choice ?? null, text: v.answer.via === "tap" ? undefined : v.answer.text }),
      (v, text) => ({ ...v, answer: { ...v.answer, text } }),
      (v) => ({ via: v.answer.via })
    ),
    decline: useCardMutation<{ id: number; reason?: string }>(
      "Couldn't decline it",
      "decline",
      CARD_BODIES["decline"],
      (c, v) => ({
        ...c,
        status: "declined",
        declineReason: v.reason?.trim() || null,
        answeredAt: Date.now(),
        deferredUntil: null,
      }),
      (v) => ({ type: "declined", body: v.reason?.trim() || null }),
      undefined,
      undefined,
      (v) => ({ hasReason: !!v.reason?.trim() })
    ),
    defer: useCardMutation<{ id: number; until: number | null; from?: "card" | "swipe" | "list" }>(
      "Couldn't snooze it",
      "defer",
      CARD_BODIES["defer"],
      (c, v) => ({ ...c, deferredUntil: v.until }),
      undefined,
      undefined,
      undefined,
      (v) => ({ from: v.from, cleared: v.until === null })
    ),
    moreInfo: useCardMutation<{
      id: number
      question: string
      via: "text" | "voice"
      voice?: VoiceNote
    }>(
      "Couldn't ask for more",
      "more-info",
      CARD_BODIES["more-info"],
      (c, v) => ({
        ...c,
        status: "needs_info",
        deferredUntil: null,
        followups: [...c.followups, { q: v.question.trim(), askedAt: Date.now(), via: v.via }],
      }),
      (v) => ({ type: "more_info_requested", body: v.question.trim() }),
      (v) => ({ mode: "ask", text: v.question }),
      (v, text) => ({ ...v, question: text }),
      (v) => ({ via: v.via })
    ),
    priority: useCardMutation<{ id: number; priority: Priority }>(
      "Couldn't change the priority",
      "priority",
      CARD_BODIES["priority"],
      (c, v) => ({ ...c, priority: v.priority }),
      (v) => ({ type: "priority", body: `→ ${v.priority}` })
    ),
    note: useCardMutation<{ id: number; body: string; voice?: VoiceNote; images?: PendingImage[]; attachments?: string[] }>(
      "Your note didn't go through",
      "note",
      CARD_BODIES["note"],
      (c) => c,
      (v) => ({ type: "note", body: v.body || photoText(v.images), attachments: v.images?.map((image) => localAttachment(image, "card_comment")) }),
      (v) => ({ mode: "note", text: v.body }),
      (v, text) => ({ ...v, body: text })
    ),
  }
}

/** Where a card sits in each cached list, read before an action takes it out, so Undo can put it back in place. */
export function cardPlaces(qc: QueryClient, id: number): [QueryKey, number][] {
  return qc.getQueriesData<Card[]>({ queryKey: ["cards"] }).flatMap(([key, list]) => {
    const index = list?.findIndex((c) => c.id === id) ?? -1
    return index < 0 ? [] : [[key, index] as [QueryKey, number]]
  })
}

/**
 * Take back an answer given a moment ago (the Undo on a swipe's toast). `card` is the card as it was before the
 * answer: it goes back where it was at once. The server refuses once an agent has the answer; then the answer stays.
 */
export function useUndoAnswer() {
  return useOptimistic<{ card: Card; places: [QueryKey, number][] }, Card>({
    failTitle: "Couldn't undo that",
    // Behind the answer it takes back, even when that one is still on its way.
    scope: "card-actions",
    touches: (v) => cardKeys(v.card.id),
    mutationFn: (v) => api<Card>(`/cards/${v.card.id}/undo-answer`, { method: "POST", json: { deferredUntil: v.card.deferredUntil } }),
    apply: (qc, { card, places }) => {
      qc.setQueryData<{ card: Card; events: CardEvent[] }>(["card", card.id], (d) => d && { ...d, card })
      for (const [key, index] of places) {
        qc.setQueryData<Card[]>(key, (list) => {
          if (!list) return list
          if (list.some((c) => c.id === card.id)) return list.map((c) => (c.id === card.id ? card : c))
          const next = [...list]
          next.splice(Math.min(index, next.length), 0, card)
          return next
        })
      }
    },
  })
}

/** One end of a link: what the other side's chip shows. */
export type LinkEnd = RelationRef & { label: string; status: string; threadId?: number }

/**
 * "Link to…": tie two cards or notes together, or take a link away. Both sides show the chip at once, wherever they are cached
 * (a card's page, a note in its thread). A link has the same id on both sides, so removing it filters by id.
 */
export function useRelationActions() {
  const touches: QueryKey[] = [["card"], ["thread"]]
  const patchSide = (qc: QueryClient, ref: RelationRef, fn: (rels: Relation[]) => Relation[]) => {
    if (ref.type === "card") qc.setQueriesData<{ card: Card; events: CardEvent[] }>({ queryKey: ["card", ref.id] }, (d) => d && { ...d, card: { ...d.card, relations: fn(d.card.relations) } })
    else qc.setQueriesData<{ thread: FeedbackThread; items: FeedbackItem[] }>({ queryKey: ["thread"] }, (d) => d && { ...d, items: d.items.map((i) => (i.id === ref.id ? { ...i, relations: fn(i.relations) } : i)) })
  }
  const same = (x: RelationRef, y: RelationRef) => x.type === y.type && x.id === y.id
  return {
    link: useOptimistic<{ a: LinkEnd; b: LinkEnd }>({
      failTitle: "Couldn't link them",
      touches,
      mutationFn: ({ a, b }) => api("/relations", { method: "POST", json: { a: { type: a.type, id: a.id }, b: { type: b.type, id: b.id } } }),
      apply: (qc, { a, b }) => {
        const id = nextTempId()
        const end = (e: LinkEnd) => ({ type: e.type, id: e.id, label: e.label, status: e.status, threadId: e.threadId })
        const add = (other: LinkEnd, direction: "out" | "in") => (rels: Relation[]) =>
          rels.some((r) => r.kind === "related" && same(r.other, other)) ? rels : [...rels, { id, kind: "related" as const, direction, other: end(other) }]
        patchSide(qc, a, add(b, "out"))
        patchSide(qc, b, add(a, "in"))
      },
    }),
    unlink: useOptimistic<{ relation: Relation; self: RelationRef }>({
      failTitle: "Couldn't remove the link",
      touches,
      mutationFn: ({ relation }) => api(`/relations/${relation.id}`, { method: "DELETE" }),
      apply: (qc, { relation, self }) => {
        const drop = (rels: Relation[]) => rels.filter((r) => r.id !== relation.id)
        patchSide(qc, self, drop)
        patchSide(qc, relation.other, drop)
      },
    }),
  }
}

export function useFeedbackActions() {
  const FB: QueryKey[] = [["threads"], ["thread"], ["home"]]
  const patchThread = (qc: QueryClient, id: number, fn: (t: FeedbackThread) => FeedbackThread) => {
    qc.setQueriesData<FeedbackThread[]>({ queryKey: ["threads"] }, (l) => l?.map((t) => (t.id === id ? fn(t) : t)))
    qc.setQueryData<{ thread: FeedbackThread; items: FeedbackItem[] }>(["thread", id], (d) => d && { ...d, thread: fn(d.thread) })
  }
  const patchItem = (qc: QueryClient, itemId: number, fn: (i: FeedbackItem) => FeedbackItem) =>
    qc.setQueriesData<{ thread: FeedbackThread; items: FeedbackItem[] }>({ queryKey: ["thread"] }, (d) => d && { ...d, items: d.items.map((i) => (i.id === itemId ? fn(i) : i)) })

  // Take a note out of its thread (-1) or put it back in order (1), keeping the counts in step.
  const shiftItem = (qc: QueryClient, item: FeedbackItem, by: 1 | -1) => {
    qc.setQueryData<{ thread: FeedbackThread; items: FeedbackItem[] }>(
      ["thread", item.threadId],
      (d) =>
        d && {
          thread: { ...d.thread, itemCount: Math.max(0, d.thread.itemCount + by) },
          items: by < 0 ? d.items.filter((i) => i.id !== item.id) : d.items.some((i) => i.id === item.id) ? d.items : [...d.items, item].sort((a, b) => a.createdAt - b.createdAt || a.id - b.id),
        }
    )
    qc.setQueriesData<FeedbackThread[]>({ queryKey: ["threads"] }, (l) => l?.map((t) => (t.id === item.threadId ? { ...t, itemCount: Math.max(0, t.itemCount + by) } : t)))
  }

  return {
    createThread: useOptimistic<{ title: string; description?: string; project?: string }, { thread: FeedbackThread }>({
      failTitle: "Couldn't start the thread",
      touches: [["threads"]],
      mutationFn: (v) => api("/feedback", { method: "POST", json: v }),
      apply: (qc, v) => {
        const t = Date.now()
        const projectName = qc.getQueryData<Project[]>(["projects"])?.find((p) => p.id === v.project)?.name ?? null
        const thread: FeedbackThread = {
          id: nextTempId(),
          projectId: v.project ?? null,
          projectName,
          title: v.title.trim(),
          description: v.description ?? null,
          status: "open",
          isInbox: false,
          isGeneral: false,
          createdAt: t,
          updatedAt: t,
          itemCount: 0,
          doneCount: 0,
          inProgressCount: 0,
          addressedWeekCount: 0,
          unseenByAgent: 0,
          unseenByMe: 0,
        }
        qc.setQueriesData<FeedbackThread[]>({ queryKey: ["threads"] }, (l) => (l ? [thread, ...l] : l))
      },
    }),
    updateThread: useOptimistic<{
      id: number
      status?: "open" | "closed"
      title?: string
      description?: string
    }>({
      failTitle: "Couldn't update the thread",
      touches: FB,
      mutationFn: (v) => api(`/feedback/${v.id}`, { method: "PATCH", json: v }),
      apply: (qc, v) =>
        patchThread(qc, v.id, (t) => ({
          ...t,
          ...(v.status && { status: v.status }),
          ...(v.title && { title: v.title }),
          ...(v.description !== undefined && { description: v.description }),
        })),
    }),
    addItem: useOptimistic<{ threadId: number; body: string; voice?: VoiceNote; images?: PendingImage[]; attachments?: string[] }>({
      fill: (v, text) => ({ ...v, body: text }),
      failTitle: "Your note didn't go through",
      mutationKey: ["feedback", "addItem"],
      idempotent: true,
      touches: FB,
      mutationFn: FEEDBACK_SENDS["addItem"],
      apply: (qc, v) => {
        track("feedback_added", { threadId: v.threadId, via: v.voice ? "voice" : "text" })
        const t = Date.now()
        const temp = nextTempId()
        ;(v as { tempId?: number }).tempId = temp
        const item: FeedbackItem = {
          id: temp,
          threadId: v.threadId,
          author: "me",
          authorName: null,
          body: v.body.trim(),
          title: v.body.trim().split(/\s+/).slice(0, 8).join(" "),
          titleSource: "fallback",
          tag: null,
          tagSource: null,
          links: [],
          relations: [],
          attachments: (v.images ?? []).map((i) => localAttachment(i, "feedback_item")),
          statusNote: null,
          statusNoteAt: null,
          status: "new",
          filing: false,
          seenByAgentAt: null,
          seenByMeAt: t,
          createdAt: t,
          updatedAt: t,
          comments: [],
        }
        qc.setQueryData<{ thread: FeedbackThread; items: FeedbackItem[] }>(
          ["thread", v.threadId],
          (d) =>
            d && {
              thread: { ...d.thread, itemCount: d.thread.itemCount + 1 },
              items: [...d.items, item],
            }
        )
      },
    }),
    // Move a note to another thread (or a project's latest thread). It leaves its old thread at once.
    moveItem: useOptimistic<{ itemId: number; fromThreadId: number; threadId?: number; projectId?: string }, { threadId: number }>({
      failTitle: "Couldn't move that note",
      touches: FB,
      mutationFn: (v) => api(`/feedback/items/${v.itemId}/move`, { method: "POST", json: v.threadId ? { threadId: v.threadId } : { projectId: v.projectId } }),
      apply: (qc, v) => {
        qc.setQueryData<{ thread: FeedbackThread; items: FeedbackItem[] }>(
          ["thread", v.fromThreadId],
          (d) => d && { thread: { ...d.thread, itemCount: Math.max(0, d.thread.itemCount - 1) }, items: d.items.filter((i) => i.id !== v.itemId) }
        )
        qc.setQueriesData<FeedbackThread[]>({ queryKey: ["threads"] }, (l) =>
          l?.map((t) => (t.id === v.fromThreadId ? { ...t, itemCount: Math.max(0, t.itemCount - 1) } : t.id === v.threadId ? { ...t, itemCount: t.itemCount + 1 } : t))
        )
      },
    }),
    // Delete a note: it leaves the thread at once. Soft on the server, so restoreItem (Undo) brings it back.
    deleteItem: useOptimistic<{ item: FeedbackItem }>({
      failTitle: "Couldn't delete that note",
      touches: FB,
      mutationFn: (v) => api(`/feedback/items/${v.item.id}`, { method: "DELETE" }),
      apply: (qc, v) => shiftItem(qc, v.item, -1),
    }),
    restoreItem: useOptimistic<{ item: FeedbackItem }>({
      failTitle: "Couldn't undo that",
      touches: FB,
      mutationFn: (v) => api(`/feedback/items/${v.item.id}/restore`, { method: "POST" }),
      apply: (qc, v) => shiftItem(qc, v.item, 1),
    }),
    updateItem: useOptimistic<{
      id: number
      body?: string
      title?: string
      tag?: NoteTag | null
      status?: FeedbackStatus
      note?: string
    }>({
      failTitle: "Couldn't save that change",
      mutationKey: ["feedback", "updateItem"],
      touches: FB,
      mutationFn: FEEDBACK_SENDS["updateItem"],
      apply: (qc, v) => {
        patchItem(qc, v.id, (i) => ({
          ...i,
          ...(v.body && { body: v.body }),
          ...(v.title?.trim() && { title: v.title.trim(), titleSource: "manual" as const }),
          ...(v.status && { status: v.status, updatedAt: Date.now() }),
          ...(v.tag !== undefined && { tag: v.tag, tagSource: v.tag ? ("manual" as const) : null }),
        }))
      },
    }),
    comment: useOptimistic<{ itemId: number; body: string; voice?: VoiceNote; images?: PendingImage[]; attachments?: string[] }>({
      fill: (v, text) => ({ ...v, body: text }),
      failTitle: "Your comment didn't go through",
      mutationKey: ["feedback", "comment"],
      idempotent: true,
      touches: FB,
      mutationFn: FEEDBACK_SENDS["comment"],
      apply: (qc, v) => {
        const t = Date.now()
        patchItem(qc, v.itemId, (i) => ({
          ...i,
          comments: [
            ...i.comments,
            {
              id: nextTempId(),
              itemId: i.id,
              author: "me",
              authorName: null,
              body: v.body.trim(),
              seenByAgentAt: null,
              seenByMeAt: t,
              createdAt: t,
              attachments: (v.images ?? []).map((i) => localAttachment(i, "feedback_comment")),
            },
          ],
        }))
      },
    }),
    // Marks things as read. Don't refetch the open thread: its "new" highlights should last for this visit.
    seen: useOptimistic<number>({
      failTitle: "Couldn't mark it as seen",
      touches: [["home"], ["threads"]],
      mutationFn: (threadId) => api(`/feedback/${threadId}/seen`, { method: "POST" }),
      apply: (qc, id) => {
        const was = qc.getQueryData<FeedbackThread[]>(["threads", null])?.find((t) => t.id === id)?.unseenByMe ?? 0
        qc.setQueriesData<FeedbackThread[]>({ queryKey: ["threads"] }, (l) => l?.map((t) => (t.id === id ? { ...t, unseenByMe: 0 } : t)))
        if (was)
          qc.setQueryData<HomeSummary>(
            ["home"],
            (h) =>
              h && {
                ...h,
                feedbackUnseenByMe: Math.max(0, h.feedbackUnseenByMe - was),
              }
          )
      },
      refresh: [["home"], ["threads"]],
    }),
  }
}

export function useSaveSettings() {
  return useOptimistic<Partial<Settings>, Settings>({
    failTitle: "Setting not saved",
    touches: [["settings"]],
    mutationFn: (patch) => api<Settings>("/settings", { method: "PATCH", json: patch }),
    apply: (qc, patch) => {
      track("settings_changed", { keys: Object.keys(patch).join(",") })
      const old = qc.getQueryData<Settings>(["settings"])
      qc.setQueryData<Settings>(["settings"], (s) => s && { ...s, ...patch })
      // Undo only the keys this change touched.
      return (c) => c.setQueryData<Settings>(["settings"], (s) => s && old && { ...s, ...Object.fromEntries(Object.keys(patch).map((k) => [k, old[k as keyof Settings]])) })
    },
  })
}

/** Upload (`blob`) or remove (`blob: null`) a project's image. The local preview shows at once. */
export function useSaveProjectIcon() {
  return useOptimistic<{ id: string; blob: Blob | null; preview: string | null }, Project>({
    failTitle: "Image not saved",
    touches: [["project"], ["projects"], ["cards"], ["home"]],
    mutationFn: (v) =>
      v.blob
        ? api<Project>(`/projects/${v.id}/icon`, { method: "PUT", body: v.blob, headers: { "Content-Type": v.blob.type } })
        : api<Project>(`/projects/${v.id}/icon`, { method: "DELETE" }),
    apply: (qc, v) => {
      const patch = { iconUrl: v.preview, iconOwnerAt: Date.now() }
      const merge = (p: Project) => ({ ...p, ...patch })
      qc.setQueryData<Project>(["project", v.id], (p) => p && merge(p))
      qc.setQueryData<Project[]>(["projects"], (l) => l?.map((p) => (p.id === v.id ? merge(p) : p)))
      qc.setQueryData<Project[]>(["projects", "all"], (l) => l?.map((p) => (p.id === v.id ? merge(p) : p)))
    },
    refresh: [["project"], ["projects"], ["cards"], ["home"]],
  })
}

export function useSaveProject() {
  const qc = useQueryClient()
  return useOptimistic<
    {
      id: string
      interrupt?: boolean
      stage?: ProjectStage
      icon?: ProjectIcon | null
      accent?: ProjectAccent | null
      guidelines?: string | null
      allowMerge?: boolean
      allowDeploy?: boolean
      allowProdData?: boolean
      allowSpend?: boolean
      spendCapUsd?: number | null
      muted?: boolean
      inCalls?: boolean
      applyDefaults?: boolean
      defaultWaitDays?: number | null
      archived?: boolean
      name?: string
      description?: string | null
      repoUrl?: string | null
    },
    Project
  >({
    failTitle: "Project not saved",
    scope: "project-settings", // in order: a quick on and off must not reach the server as off, on
    touches: [["project"], ["projects"]],
    mutationFn: (v) => api<Project>(`/projects/${v.id}`, { method: "PATCH", json: v }),
    apply: (qc, v) => {
      const { id, archived, ...patch } = v
      const merge = (p: Project) =>
        ({
          ...p,
          ...Object.fromEntries(Object.entries(patch).filter(([, x]) => x !== undefined)),
          ...(archived === undefined ? {} : { archivedAt: archived ? Date.now() : null }),
        }) as Project
      qc.setQueryData<Project>(["project", id], (p) => p && merge(p))
      qc.setQueryData<Project[]>(["projects"], (l) => l?.map((p) => (p.id === id ? merge(p) : p)).filter((p) => !p.archivedAt))
      qc.setQueryData<Project[]>(["projects", "all"], (l) => l?.map((p) => (p.id === id ? merge(p) : p)))
    },
    // The last save in line refetches: an earlier one would show the server's older value over a newer tap.
    // Cards too: whether one shows "If you don't answer by…" comes from the project (#264).
    refresh: () => (qc.isMutating({ predicate: (m) => m.options.scope?.id === "project-settings" }) > 1 ? [] : [["project"], ["projects"], ["cards"], ["card"]]),
  })
}

/** The slugified form the server will store (worker/util.ts `slugify`), so the field can show it at once. */
export const toSlug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)

/**
 * A new slug for a project (#255). "Old slugs" lists the old one at once; when the server says yes, the page moves
 * to the new address (replacing the old one, on the Settings tab) and lists, cards and notes reload under it.
 */
export function useRenameProject() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  return useOptimistic<{ id: string; slug: string }, Project>({
    failTitle: "Slug not changed",
    touches: (v) => [["project", v.id]],
    mutationFn: (v) => api<Project>(`/projects/${encodeURIComponent(v.id)}/slug`, { method: "POST", json: { slug: v.slug } }),
    apply: (qc, v) => {
      const slug = toSlug(v.slug)
      qc.setQueryData<Project>(["project", v.id], (p) => p && { ...p, aliases: [v.id, ...p.aliases.filter((a) => a !== slug)] })
    },
    onOk: (v) => {
      const slug = toSlug(v.slug)
      if (slug === v.id) return
      // The new address shows the project at once: the old entry under its new id, until the reload below lands.
      const before = qc.getQueryData<Project>(["project", v.id])
      if (before) qc.setQueryData<Project>(["project", slug], { ...before, id: slug })
      navigate(`/projects/${slug}`, { replace: true, state: { tab: "settings" } })
      for (const key of [["projects"], ["cards"], ["home"], ["threads"], ["project", v.id]]) qc.invalidateQueries({ queryKey: key })
    },
    refresh: [],
  })
}

/** Remove an old slug: it stops reaching the project, and a new project may take it. Gone from the list at once. */
export function useRemoveAlias() {
  return useOptimistic<{ id: string; alias: string }, Project>({
    failTitle: "Old slug not removed",
    touches: (v) => [["project", v.id]],
    mutationFn: (v) => api<Project>(`/projects/${encodeURIComponent(v.id)}/aliases/${encodeURIComponent(v.alias)}`, { method: "DELETE" }),
    apply: (qc, v) => {
      qc.setQueryData<Project>(["project", v.id], (p) => p && { ...p, aliases: p.aliases.filter((a) => a !== v.alias) })
    },
  })
}

export async function transcribeAudio(blob: Blob) {
  return api<{ text: string }>("/transcribe", {
    method: "POST",
    body: blob,
    headers: { "Content-Type": blob.type || "audio/webm" },
  })
}
