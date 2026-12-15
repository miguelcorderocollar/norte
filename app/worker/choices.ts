/** Choices that start with "I", "I'll", "You" etc. don't say who acts. The user reads them out of context. */
const FIRST_PERSON = /^\s*(i|i'll|i’ll|i'd|i’d|i'm|i’m|i've|i’ve|you|you'll|you’ll|you'd|you’d|you're|you’re|we|we'll|we’ll)(\s|$)/i

export function ambiguousChoices(choices: string[] | undefined): string[] {
  return (choices ?? []).filter((c) => FIRST_PERSON.test(c))
}

/** A light warning for the `ask` reply. Never a rejection. */
export function actorWarning(choices: string[] | undefined): string {
  const bad = ambiguousChoices(choices)
  if (!bad.length) return ""
  return `\n\nHeads up: ${bad.map((c) => `"${c}"`).join(", ")} doesn't say who acts. The user reads choices out of context, so "I" and "you" are unclear. Name the actor ("User merges" / "Agent merges"). The card was created as is. If it matters, withdraw it and ask again. See skills/norte/writing-cards.md.`
}

/** Tasks only have Done / Can't do. Choices on a task are ignored, so say so. Never a rejection. */
export function taskChoicesWarning(type: string | undefined, choices: string[] | undefined): string {
  if (type !== "task" || !choices?.length) return ""
  return "\n\nHeads up: tasks only have Done / Can't do, so the choices you sent were ignored. The card was created as a task with Done / Can't do. For a question with options, use type question or offer."
}
