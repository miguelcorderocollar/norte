import { PRIORITIES, type Card } from "@shared/model"

export type Group = "project" | "priority"

const KEY = "norte.cards.group"

/** The grouping last picked in the filters, on this device. */
export function rememberedGroup(): Group | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === "project" || v === "priority" ? v : null
  } catch {
    return null
  }
}

export function rememberGroup(group: Group) {
  try {
    localStorage.setItem(KEY, group)
  } catch {
    // Private mode or a full store: the address still holds it for this visit.
  }
}

/**
 * How a Cards list is grouped: the address first (`group=project` or `group=priority`), then the last pick on this device,
 * then by priority where the order is "what to answer first" (Waiting and Tasks, #253) and by project elsewhere.
 */
export function resolveGroup(param: string | null, tab: string, remembered: Group | null): Group {
  if (param === "project" || param === "priority") return param
  if (remembered) return remembered
  return tab === "waiting" || tab === "tasks" ? "priority" : "project"
}

/** The priority group that waiting blocking cards go in, above High: work is stopped on them. */
export const BLOCKING_GROUP = "blocking"
const PRIORITY_GROUP_ORDER: string[] = [BLOCKING_GROUP, ...PRIORITIES.map((p) => p.id)]

/**
 * Cards in groups, each group in the order of the list (projects by first appearance; by priority: waiting blocking
 * cards first, then High to Low). Empty groups don't exist.
 */
export function groupCards(cards: Card[], by: Group) {
  const groups = new Map<string, { key: string; cards: Card[] }>()
  for (const c of cards) {
    const key = by === "project" ? c.projectId : c.blocking && c.status === "waiting" ? BLOCKING_GROUP : c.priority
    if (!groups.has(key)) groups.set(key, { key, cards: [] })
    groups.get(key)!.cards.push(c)
  }
  const list = [...groups.values()]
  if (by === "priority") list.sort((a, b) => PRIORITY_GROUP_ORDER.indexOf(a.key) - PRIORITY_GROUP_ORDER.indexOf(b.key))
  return list
}
