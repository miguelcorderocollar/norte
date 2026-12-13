// Train mode: keep the last data on the phone, queue card actions while offline, send them when the connection is back.
//
// - Queries are saved to localStorage, so the app opens offline with the last cards and threads.
// - Mutations pause while offline (TanStack's default). Card actions are saved too, so a reload doesn't lose them.
//   After a reload the optimistic change is already in the saved cache; only the send is replayed (defaults below).
// - A 409 on replay (already answered, withdrawn) says so in a toast and refetches the truth. Nothing retries forever.
import { onlineManager, type QueryClient } from "@tanstack/react-query"
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister"
import { toast } from "@/components/ui/toast"
import { api, ApiError, CARD_BODIES, withReplay } from "./api"

// TanStack assumes online until an event says otherwise, so a page opened offline must be told.
onlineManager.setOnline(navigator.onLine)

const DAY = 24 * 60 * 60 * 1000

export const persister = createSyncStoragePersister({ storage: window.localStorage, key: "norte-cache", throttleTime: 100 })

export const persistOptions = {
  persister,
  maxAge: DAY,
  buster: "1",
  dehydrateOptions: {
    // Voice notes can't be replayed after a reload (the recording isn't saved), so they aren't queued.
    shouldDehydrateMutation: (m: { state: { isPaused: boolean; variables?: unknown } }) =>
      m.state.isPaused && !(m.state.variables as { voice?: unknown } | undefined)?.voice,
  },
}

/** Query cache entries must outlive the page for the saved copy to be useful. */
export const OFFLINE_GC_TIME = DAY

export function registerOfflineMutations(qc: QueryClient) {
  for (const path of Object.keys(CARD_BODIES)) {
    qc.setMutationDefaults(["card", path], {
      scope: { id: "card-actions" },
      mutationFn: (v: { id: number }) => api(`/cards/${v.id}/${path}`, { method: "POST", json: withReplay(CARD_BODIES[path](v), true) }),
      onError: (e: Error) => {
        toast.add({ title: "A change made offline didn't go through", description: e instanceof ApiError ? e.message : "It could not be sent.", type: "error" })
      },
      onSettled: () => Promise.all([["cards"], ["card"], ["home"], ["projects"], ["project"]].map((queryKey) => qc.invalidateQueries({ queryKey }))),
    })
  }
}

