/** How long the second key of a sequence (G then C) may take. */
export const SEQUENCE_MS = 1500

type KeyMap = Record<string, unknown>

/** Keys that start a sequence: the first word of any "g c" style name. */
const starts = (maps: KeyMap[], first: string) => maps.some((m) => Object.keys(m).some((k) => k.startsWith(`${first} `)))

/**
 * What one key press means, given every key map on screen and the first key of a sequence if one is pending.
 * `run`: the names to look up in each map, in order. `wait`: this key starts a sequence. `null`: nothing.
 * After a first key, only its sequences count: G then X never runs plain X.
 */
export function resolveKey(key: string, pending: string | null, maps: KeyMap[]): { run: string[] } | { wait: string } | null {
  const lower = key.toLowerCase()
  if (pending) {
    const name = `${pending} ${lower}`
    return maps.some((m) => name in m) ? { run: [name] } : null
  }
  if (maps.some((m) => key in m || lower in m)) return { run: [key, lower] }
  return key.length === 1 && starts(maps, lower) ? { wait: lower } : null
}

/** The tab to land on when [ or ] steps through a row of tabs. Stops at either end. */
export function stepTab<T extends string>(tabs: readonly T[], current: T, by: 1 | -1): T {
  const i = tabs.indexOf(current)
  return tabs[Math.min(Math.max(i + by, 0), tabs.length - 1)] ?? current
}
