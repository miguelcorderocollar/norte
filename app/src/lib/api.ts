import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type {
  Answer,
  Card,
  CardEvent,
  FeedbackItem,
  FeedbackStatus,
  FeedbackThread,
  HomeSummary,
  Project,
  SearchResults,
  SearchType,
  Settings,
} from "@shared/model"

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
    headers: { ...(json !== undefined ? { "Content-Type": "application/json" } : {}), ...rest.headers },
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
  useQuery({ queryKey: ["cards", q], queryFn: () => api<Card[]>(`/cards?${qs(q)}`), ...opts })
export const useCard = (id: number) =>
  useQuery({ queryKey: ["card", id], queryFn: () => api<{ card: Card; events: CardEvent[] }>(`/cards/${id}`) })
export const useProjects = () => useQuery({ queryKey: ["projects"], queryFn: () => api<Project[]>("/projects") })
export const useProject = (id: string) => useQuery({ queryKey: ["project", id], queryFn: () => api<Project>(`/projects/${id}`) })
export const useThreads = (project?: string) =>
  useQuery({ queryKey: ["threads", project ?? null], queryFn: () => api<FeedbackThread[]>(`/feedback${project ? `?project=${project}` : ""}`) })
export const useThread = (id: number) =>
  useQuery({ queryKey: ["thread", id], queryFn: () => api<{ thread: FeedbackThread; items: FeedbackItem[] }>(`/feedback/${id}`) })
/** Search as you type. The caller debounces; results are cached per query and the last ones stay up while the next load. */
export const useSearch = (q: string, opts?: { type?: SearchType[]; limit?: number }) => {
  const query = q.trim()
  const p = new URLSearchParams({ q: query })
  if (opts?.type?.length) p.set("type", opts.type.join(","))
  if (opts?.limit) p.set("limit", String(opts.limit))
  return useQuery({
    queryKey: ["search", p.toString()],
    queryFn: () => api<SearchResults>(`/search?${p}`),
    enabled: query.length > 0,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })
}
export const useSettings = () => useQuery({ queryKey: ["settings"], queryFn: () => api<Settings>("/settings") })

/** After any change, refresh everything that might show it. Cheap at this scale. */
export function useRefresh() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries()
}

export function useCardActions() {
  const refresh = useRefresh()
  const opts = { onSuccess: refresh }
  return {
    answer: useMutation({ mutationFn: (v: { id: number; answer: Answer }) => api<Card>(`/cards/${v.id}/answer`, { method: "POST", json: v.answer }), ...opts }),
    decline: useMutation({ mutationFn: (v: { id: number; reason?: string }) => api<Card>(`/cards/${v.id}/decline`, { method: "POST", json: { reason: v.reason } }), ...opts }),
    defer: useMutation({ mutationFn: (v: { id: number; until: number }) => api<Card>(`/cards/${v.id}/defer`, { method: "POST", json: { until: v.until } }), ...opts }),
    moreInfo: useMutation({
      mutationFn: (v: { id: number; question: string; via: "text" | "voice" }) =>
        api<Card>(`/cards/${v.id}/more-info`, { method: "POST", json: { question: v.question, via: v.via } }),
      ...opts,
    }),
    note: useMutation({ mutationFn: (v: { id: number; body: string }) => api<Card>(`/cards/${v.id}/note`, { method: "POST", json: { body: v.body } }), ...opts }),
  }
}

export function useFeedbackActions() {
  const qc = useQueryClient()
  const refresh = useRefresh()
  const opts = { onSuccess: refresh }
  return {
    createThread: useMutation({
      mutationFn: (v: { title: string; description?: string; project?: string }) => api<{ thread: FeedbackThread }>("/feedback", { method: "POST", json: v }),
      ...opts,
    }),
    updateThread: useMutation({
      mutationFn: (v: { id: number; status?: "open" | "closed"; title?: string; description?: string }) =>
        api(`/feedback/${v.id}`, { method: "PATCH", json: v }),
      ...opts,
    }),
    addItem: useMutation({ mutationFn: (v: { threadId: number; body: string }) => api(`/feedback/${v.threadId}/items`, { method: "POST", json: { body: v.body } }), ...opts }),
    updateItem: useMutation({
      mutationFn: (v: { id: number; body?: string; status?: FeedbackStatus; note?: string }) => api(`/feedback/items/${v.id}`, { method: "PATCH", json: v }),
      ...opts,
    }),
    comment: useMutation({ mutationFn: (v: { itemId: number; body: string }) => api(`/feedback/items/${v.itemId}/comments`, { method: "POST", json: { body: v.body } }), ...opts }),
    // Don't refetch the open thread: its "new" highlights should last for this visit.
    seen: useMutation({
      mutationFn: (threadId: number) => api(`/feedback/${threadId}/seen`, { method: "POST" }),
      onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ["home"] }), qc.invalidateQueries({ queryKey: ["threads"] })]),
    }),
  }
}

export function useSaveSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<Settings>) => api<Settings>("/settings", { method: "PATCH", json: patch }),
    onSuccess: (s) => qc.setQueryData(["settings"], s),
  })
}

export function useSaveProject() {
  const refresh = useRefresh()
  return useMutation({
    mutationFn: (v: { id: string; interrupt?: boolean; budget?: number | null; name?: string; description?: string | null; repoUrl?: string | null }) =>
      api<Project>(`/projects/${v.id}`, { method: "PATCH", json: v }),
    onSuccess: refresh,
  })
}

export async function transcribeAudio(blob: Blob) {
  return api<{ text: string }>("/transcribe", { method: "POST", body: blob, headers: { "Content-Type": blob.type || "audio/webm" } })
}
