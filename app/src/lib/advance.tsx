import { useNavigate } from "react-router"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { useCards, useSaveSettings, useSettings, type CardQuery } from "./api"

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
export function useAutoAdvance() {
  const settings = useSettings()
  const save = useSaveSettings()
  const navigate = useNavigate()
  const waiting = useCards(WAITING_QUERY)
  const enabled = settings.data?.autoAdvance ?? true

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
  const goNext = (currentId: number) => {
    const next = waiting.data?.find((c) => c.id !== currentId)
    if (next) navigate(`/cards/${next.id}`, { replace: true })
    else {
      toast.add({
        title: "That was the last one",
        description: "Nothing else is waiting on you.",
      })
      navigate("/", { replace: true })
    }
    explain(currentId)
  }

  return { enabled, explain, goNext }
}
