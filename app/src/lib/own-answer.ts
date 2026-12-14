/** The "Other…" path on a card: answering in your own words instead of tapping a choice. Pure, so it can be tested. */

export type ReplyBox = {
  mode: "reply" | "ask" | "note"
  /** The choice currently picked, if any. */
  picked: string | null
  /** "Other…" was tapped: the next thing sent is your own words. */
  own: boolean
  hasChoices: boolean
  /** The box's placeholder for this mode when no choice is involved. */
  base: string
}

/** What the text box says. With choices it says nothing about "Other": the chip does that. */
export function replyPlaceholder({ mode, picked, own, hasChoices, base }: ReplyBox): string {
  if (mode !== "reply") return base
  if (picked) return `Add a note to "${picked}" (optional)`
  if (own) return "Your answer"
  return hasChoices ? "Or say it in your own words" : base
}

/** The answer an agent gets: a choice, text only, or both. Empty text is dropped; no choice and no text is no answer. */
export function answerParts(picked: string | null, text?: string): { choice?: string; text?: string } | null {
  const t = text?.trim() || undefined
  if (!picked && !t) return null
  return { ...(picked ? { choice: picked } : {}), ...(t ? { text: t } : {}) }
}

/** Tapping "Other…" clears any picked choice. Tapping it again turns it off. Picking a choice turns it off too. */
export function toggleOwn(own: boolean, picked: string | null): { own: boolean; picked: string | null } {
  return own && !picked ? { own: false, picked: null } : { own: true, picked: null }
}
