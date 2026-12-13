/**
 * The limit on waiting cards for a project. 0 or less means no limit (the default, Miguel 2026-12-13:
 * "if you need 50 cards, we can have 50 cards"). A project's own limit wins over the global one.
 */
export function cardLimit(projectBudget: number | null, globalBudget: number): number | null {
  const b = projectBudget ?? globalBudget
  return b > 0 ? b : null
}

/** True when a new non-blocking card would go past the limit. */
export function overLimit(waiting: number, projectBudget: number | null, globalBudget: number, blocking = false) {
  const limit = cardLimit(projectBudget, globalBudget)
  return !blocking && limit !== null && waiting >= limit
}
