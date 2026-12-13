import { useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { api, qs, useCards, useSaveSettings, useSettings, type CardQuery } from "./api"
import type { Card } from "@shared/model"

/** The queue "Waiting on you" shows: the next card to move on to when none is chosen. */
export const WAITING_QUERY: CardQuery = {
  status: ["waiting"],
  order: "focus",
  limit: 50,
}

/**
 * What happens after you answer a card: move on to the next waiting one (a setting, on by default).
 * The first time, a short notice says so and offers both ways out.
 */
export function useAutoAdvance({ prefetch = false }: { prefetch?: boolean } = {}) {
  const settings = useSettings()
  const save = useSaveSettings()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const enabled = settings.data?.autoAdvance ?? true
  // Pages that move on from a single card (not focus, which has its own queue) warm the list so moving on is instant.
  useCards(WAITING_QUERY, { enabled: prefetch && enabled })

  /** Explain the move once. Call it right after the card moves on. */
  const explain = (answeredId: number) => {
    if (!settings.data || settings.data.autoAdvanceNoticeSeen) return
    save.mutate({ autoAdvanceNoticeSeen: true })
    const id = toast.add({
      title: "Moved on to the next card",
      timeout: 12_000,
      description: (
        <span className="flex flex-col gap-2">
          <span>Norte does this after each answer. You can change it any time.</span>
          <span className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                toast.close(id)
                navigate("/settings")
              }}
            >
              Change in settings
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                toast.close(id)
                save.mutate({ autoAdvance: false })
                navigate(`/cards/${answeredId}`)
              }}
            >
              Go back manually instead
            </Button>
          </span>
        </span>
      ),
    })
  }

  /** From a single card's page: open the next waiting card, or go home when that was the last. */
  const goNext = async (currentId: number) => {
    // The cached list already has this card taken out (optimistic). If it isn't there yet, fetch it rather than guess.
    const key = ["cards", WAITING_QUERY]
    const list = qc.getQueryData<Card[]>(key) ?? (await qc.fetchQuery({ queryKey: key, queryFn: () => api<Card[]>(`/cards?${qs(WAITING_QUERY)}`) }).catch(() => undefined))
    const next = list?.find((c) => c.id !== currentId)
    if (next) navigate(`/cards/${next.id}`, { replace: true })
    else if (list) {
      toast.add({ title: "That was the last one", description: "Nothing else is waiting on you." })
      navigate("/", { replace: true })
    } else navigate("/focus", { replace: true }) // couldn't load the list: focus loads it itself
    explain(currentId)
  }

  return { enabled, explain, goNext }
}
