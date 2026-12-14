// Train mode: keep the last data on the phone, queue card actions while offline, send them when the connection is back.
//
// - Queries are saved to localStorage, so the app opens offline with the last cards and threads.
// - Mutations pause while offline (TanStack's default). Card actions and notes (add, comment, status) are saved too, so a reload doesn't lose them.
//   After a reload the optimistic change is already in the saved cache; only the send is replayed (defaults below).
// - A 409 on replay (already answered, withdrawn) says so in a toast and refetches the truth. Nothing retries forever.
import { onlineManager, type QueryClient } from "@tanstack/react-query"
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister"
import { toast } from "@/components/ui/toast"
import { flushNotes, whenPlaced } from "./note-outbox"
import { api, ApiError, CARD_BODIES, FEEDBACK_SENDS, onReconnect, probeNow, withReplay } from "./api"

// TanStack assumes online until an event says otherwise, so a page opened offline must be told.
onlineManager.setOnline(navigator.onLine)

const DAY = 24 * 60 * 60 * 1000

export const persister = createSyncStoragePersister({ storage: window.localStorage, key: "norte-cache", throttleTime: 100 })

export const persistOptions = {
  persister,
  maxAge: DAY,
  buster: "1",
  dehydrateOptions: {
    // Voice notes and images can't be replayed after a reload (the recording and the picked files aren't saved), so they aren't queued.
    // Neither is a note for a thread that only exists on this phone yet. (A comment on a note added offline is saved:
    // it is sent after that note, whose real id it then uses.)
    // Only keyed mutations are saved: they have a send registered below. Anything else can't be replayed.
    shouldDehydrateMutation: (m: { options: { mutationKey?: unknown }; state: { isPaused: boolean; variables?: unknown } }) => {
      const v = m.state.variables as { voice?: unknown; images?: unknown[]; threadId?: number } | undefined
      return m.state.isPaused && !!m.options.mutationKey && !v?.voice && !v?.images?.length && !((v?.threadId ?? 1) <= 0)
    },
  },
}

/** Query cache entries must outlive the page for the saved copy to be useful. */
export const OFFLINE_GC_TIME = DAY

/** A saved action that couldn't reach the server (not one the server refused) waits for the connection and tries again. */
/** The toast for a saved action that was refused or could not be sent. Carries the text, so it can be copied and sent again. */
function failedOffline(e: Error, v: unknown) {
  const text = (v as { body?: string } | undefined)?.body?.trim()
  const why = e instanceof ApiError ? e.message : "It could not be sent."
  toast.add({ title: "A change made offline didn't go through", description: text ? `${why} Your text: "${text}"` : why, type: "error", timeout: text ? 0 : undefined })
}

const networkRetry = (n: number, e: Error) => !(e instanceof ApiError) && n < 3

const FEEDBACK_REFRESH = [["threads"], ["thread"], ["home"]]

export function registerOfflineMutations(qc: QueryClient) {
  // Quick notes kept offline go out when the connection is back (and at start, after a reload).
  // A note shows up once it's filed (#164), so look again then.
  const refreshNotes = () => FEEDBACK_REFRESH.forEach((queryKey) => qc.invalidateQueries({ queryKey }))
  const sendNotes = () => void flushNotes((itemId) => (itemId ? void whenPlaced(itemId).then(refreshNotes) : refreshNotes()))
  onlineManager.subscribe((online) => online && sendNotes())
  onReconnect(sendNotes)
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return
    probeNow()
    sendNotes()
  })
  sendNotes()
  for (const [name, send] of Object.entries(FEEDBACK_SENDS)) {
    qc.setMutationDefaults(["feedback", name], {
      scope: { id: "card-actions" },
      retry: networkRetry,
      mutationFn: send,
      onError: failedOffline,
      onSettled: () => Promise.all(FEEDBACK_REFRESH.map((queryKey) => qc.invalidateQueries({ queryKey }))),
    })
  }
  for (const path of Object.keys(CARD_BODIES)) {
    qc.setMutationDefaults(["card", path], {
      scope: { id: "card-actions" },
      retry: networkRetry,
      mutationFn: (v: { id: number }) => api(`/cards/${v.id}/${path}`, { method: "POST", json: withReplay(CARD_BODIES[path](v), true) }),
      onError: failedOffline,
      onSettled: () => Promise.all([["cards"], ["card"], ["home"], ["projects"], ["project"]].map((queryKey) => qc.invalidateQueries({ queryKey }))),
    })
  }
}

