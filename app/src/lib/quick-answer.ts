import { useQueryClient } from "@tanstack/react-query"
import type { Card } from "@shared/model"
import { toast } from "@/components/ui/toast"
import { cardPlaces, useCardActions, useUndoAnswer } from "./api"
import { haptic } from "./haptics"

/** The agent's pick as an answer: the choice itself when it is one of the choices, otherwise the same text the card's "Go with" button sends. Null when there is no pick to go with from a list (an offer whose pick is "No" is a decline, which asks for a reason). */
export function pickAnswer(card: Pick<Card, "type" | "choices" | "recommended">): { choice?: string; text?: string } | null {
  const pick = card.recommended
  if (!pick || (card.type === "offer" && pick === "No")) return null
  return card.choices.includes(pick) ? { choice: pick } : { text: `Go with your pick: ${pick}` }
}

/** Answer from a list in one move, optimistic, with Undo on the toast for 5 seconds. */
export function useQuickAnswer(card: Card) {
  const qc = useQueryClient()
  const { answer } = useCardActions()
  const undo = useUndoAnswer()
  return (a: { choice?: string; text?: string }, title: string, description?: string) => {
    const places = cardPlaces(qc, card.id)
    answer.mutate({ id: card.id, answer: { ...a, via: "tap" } })
    haptic("done")
    const id = toast.add({
      title,
      description,
      timeout: 5000,
      actionProps: {
        children: "Undo",
        onClick: () => {
          toast.close(id)
          undo.mutate({ card, places })
        },
      },
    })
  }
}
