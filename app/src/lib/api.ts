import { useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query"
import type { Answer, Card, CardEvent, FeedbackItem, FeedbackStatus, FeedbackThread, HomeSummary, Project, Settings } from "@shared/model"
import { toast } from "@/components/ui/toast"

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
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
}

export type CardQuery = {
  status?: string[]
  project?: string
  kind?: string[]
  effort?: string[]
  q?: string
  order?: "focus" | "recent" | "random"
  blocking?: boolean
  deferred?: boolean
  limit?: number
}

function qs(q: CardQuery) {
  const p = new URLSearchParams()
  if (q.status?.length) p.set("status", q.status.join(","))
  if (q.project) p.set("project", q.project)
  if (q.kind?.length) p.set("kind", q.kind.join(","))
  if (q.effort?.length) p.set("effort", q.effort.join(","))
  if (q.q) p.set("q", q.q)
  if (q.order) p.set("order", q.order)
  if (q.blocking) p.set("blocking", "1")
  if (q.deferred) p.set("deferred", "1")
  if (q.limit) p.set("limit", String(q.limit))
  return p.toString()
}

export const useMe = () =>
  useQuery({
    queryKey: ["me"],
    queryFn: () => api<Me>("/me"),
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
export const useCard = (id: number) =>
  useQuery({
    queryKey: ["card", id],
    queryFn: () => api<{ card: Card; events: CardEvent[] }>(`/cards/${id}`),
  })
export const useProjects = () =>
  useQuery({
    queryKey: ["projects"],
    queryFn: () => api<Project[]>("/projects"),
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
  })
export const useSettings = () =>
  useQuery({
    queryKey: ["settings"],
    queryFn: () => api<Settings>("/settings"),
  })

// ---------- optimistic mutations ----------
//
// Every action updates the screen at once, then syncs in the background.
// The pattern is TanStack Query's "optimistic updates via the cache":
//   onMutate  - cancel in-flight fetches, snapshot what we're about to touch, apply the change
//   onError   - put the snapshot back and say what happened
//   onSettled - refetch, so the server stays the source of truth
// https://tanstack.com/query/v5/docs/framework/react/guides/optimistic-updates

type Snapshot = [QueryKey, unknown][]

type OptimisticOptions<V, R> = {
  mutationFn: (v: V) => Promise<R>
  /** Query-key prefixes this action changes. They are snapshotted and restored on failure. */
  touches: QueryKey[]
  /** Apply the expected result to the cache. */
  apply: (qc: QueryClient, v: V) => void
  /** Toast title when the server says no. */
  failTitle: string
  /** Prefixes to refetch afterwards. Default: everything. */
  refresh?: QueryKey[]
  onFail?: (e: Error, v: V) => void
}

/** One helper for every mutation, so each is optimistic with rollback in the same way. */
export function useOptimistic<V, R = unknown>(o: OptimisticOptions<V, R>) {
  const qc = useQueryClient()
  return useMutation<R, Error, V, { snapshot: Snapshot }>({
    mutationFn: o.mutationFn,
    onMutate: async (v) => {
      await Promise.all(o.touches.map((queryKey) => qc.cancelQueries({ queryKey })))
      const snapshot = o.touches.flatMap((queryKey) => qc.getQueriesData({ queryKey }))
      o.apply(qc, v)
      return { snapshot }
    },
    onError: (e, v, ctx) => {
      for (const [key, data] of ctx?.snapshot ?? []) qc.setQueryData(key, data)
      toast.add({ title: o.failTitle, description: e.message, type: "error" })
      o.onFail?.(e, v)
    },
    onSettled: () => (o.refresh ? Promise.all(o.refresh.map((queryKey) => qc.invalidateQueries({ queryKey }))) : qc.invalidateQueries()),
  })
}

let tempId = -1
const nextTempId = () => tempId--

const CARD_KEYS: QueryKey[] = [["cards"], ["card"], ["home"], ["projects"], ["project"]]

/** Does a card still belong in a list that was fetched with these filters? Mirrors the server. */
function belongs(card: Card, q: CardQuery) {
  if (q.status?.length && !q.status.includes(card.status)) return false
  if (!q.deferred && card.deferredUntil && card.deferredUntil > Date.now()) return false
  return true
}

/** Change one card everywhere it's shown: its page, every list (leaving the ones it no longer fits), the home counts. */
function patchCard(qc: QueryClient, id: number, fn: (c: Card) => Card, event?: { type: string; body: string | null }) {
  let before: Card | undefined
  let after: Card | undefined
  qc.setQueriesData<{ card: Card; events: CardEvent[] }>({ queryKey: ["card", id] }, (d) => {
    if (!d) return d
    before = d.card
    after = fn(d.card)
    const events = event
      ? [
          ...d.events,
          {
            id: nextTempId(),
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
    if (!list?.some((c) => c.id === id)) continue
    const q = (key[1] ?? {}) as CardQuery
    qc.setQueryData<Card[]>(
      key,
      list.flatMap((c) => {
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
    if (was && !is) {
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
}

function useCardMutation<V extends { id: number }>(
  failTitle: string,
  path: string,
  body: (v: V) => unknown,
  patch: (c: Card, v: V) => Card,
  event?: (v: V) => { type: string; body: string | null }
) {
  return useOptimistic<V, Card>({
    failTitle,
    touches: CARD_KEYS,
    mutationFn: (v) => api<Card>(`/cards/${v.id}/${path}`, { method: "POST", json: body(v) }),
    apply: (qc, v) => patchCard(qc, v.id, (c) => patch(c, v), event?.(v)),
  })
}

export function useCardActions() {
  return {
    answer: useCardMutation<{ id: number; answer: Answer }>(
      "Your answer didn't go through",
      "answer",
      (v) => v.answer,
      (c, v) => ({
        ...c,
        status: "answered",
        answer: v.answer,
        answeredAt: Date.now(),
        declineReason: null,
        deferredUntil: null,
      }),
      (v) => ({
        type: "answered",
        body: [v.answer.choice && `Chose: ${v.answer.choice}`, v.answer.text].filter(Boolean).join("\n"),
      })
    ),
    decline: useCardMutation<{ id: number; reason?: string }>(
      "Couldn't decline it",
      "decline",
      (v) => ({ reason: v.reason }),
      (c, v) => ({
        ...c,
        status: "declined",
        declineReason: v.reason?.trim() || null,
        answeredAt: Date.now(),
        deferredUntil: null,
      }),
      (v) => ({ type: "declined", body: v.reason?.trim() || null })
    ),
    defer: useCardMutation<{ id: number; until: number }>(
      "Couldn't snooze it",
      "defer",
      (v) => ({ until: v.until }),
      (c, v) => ({ ...c, deferredUntil: v.until })
    ),
    moreInfo: useCardMutation<{
      id: number
      question: string
      via: "text" | "voice"
    }>(
      "Couldn't ask for more",
      "more-info",
      (v) => ({ question: v.question, via: v.via }),
      (c, v) => ({
        ...c,
        status: "needs_info",
        deferredUntil: null,
        followups: [...c.followups, { q: v.question.trim(), askedAt: Date.now(), via: v.via }],
      }),
      (v) => ({ type: "more_info_requested", body: v.question.trim() })
    ),
    note: useCardMutation<{ id: number; body: string }>(
      "Your note didn't go through",
      "note",
      (v) => ({ body: v.body }),
      (c) => c,
      (v) => ({ type: "note", body: v.body })
    ),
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
          createdAt: t,
          updatedAt: t,
          itemCount: 0,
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
    addItem: useOptimistic<{ threadId: number; body: string }>({
      failTitle: "Your note didn't go through",
      touches: FB,
      mutationFn: (v) =>
        api(`/feedback/${v.threadId}/items`, {
          method: "POST",
          json: { body: v.body },
        }),
      apply: (qc, v) => {
        const t = Date.now()
        const item: FeedbackItem = {
          id: nextTempId(),
          threadId: v.threadId,
          author: "me",
          authorName: null,
          body: v.body.trim(),
          status: "new",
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
    updateItem: useOptimistic<{
      id: number
      body?: string
      status?: FeedbackStatus
      note?: string
    }>({
      failTitle: "Couldn't change the status",
      touches: FB,
      mutationFn: (v) => api(`/feedback/items/${v.id}`, { method: "PATCH", json: v }),
      apply: (qc, v) =>
        patchItem(qc, v.id, (i) => ({
          ...i,
          ...(v.body && { body: v.body }),
          ...(v.status && { status: v.status }),
        })),
    }),
    comment: useOptimistic<{ itemId: number; body: string }>({
      failTitle: "Your comment didn't go through",
      touches: FB,
      mutationFn: (v) =>
        api(`/feedback/items/${v.itemId}/comments`, {
          method: "POST",
          json: { body: v.body },
        }),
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
    apply: (qc, patch) => qc.setQueryData<Settings>(["settings"], (s) => s && { ...s, ...patch }),
    refresh: [["settings"]],
  })
}

export function useSaveProject() {
  return useOptimistic<
    {
      id: string
      interrupt?: boolean
      budget?: number | null
      name?: string
      description?: string | null
      repoUrl?: string | null
    },
    Project
  >({
    failTitle: "Project not saved",
    touches: [["project"], ["projects"]],
    mutationFn: (v) => api<Project>(`/projects/${v.id}`, { method: "PATCH", json: v }),
    apply: (qc, v) => {
      const { id, ...patch } = v
      const merge = (p: Project) =>
        ({
          ...p,
          ...Object.fromEntries(Object.entries(patch).filter(([, x]) => x !== undefined)),
        }) as Project
      qc.setQueryData<Project>(["project", id], (p) => p && merge(p))
      qc.setQueryData<Project[]>(["projects"], (l) => l?.map((p) => (p.id === id ? merge(p) : p)))
    },
    refresh: [["project"], ["projects"]],
  })
}

export async function transcribeAudio(blob: Blob) {
  return api<{ text: string }>("/transcribe", {
    method: "POST",
    body: blob,
    headers: { "Content-Type": blob.type || "audio/webm" },
  })
}
