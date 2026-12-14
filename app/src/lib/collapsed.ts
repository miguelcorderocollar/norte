import { useState } from "react"

const read = (key: string): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]")
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []
  } catch {
    return []
  }
}

/** Every key folded, or none: one tap folds the lot, the next opens it again. */
export function toggleAll(collapsed: string[], keys: string[]) {
  return keys.length > 0 && keys.every((k) => collapsed.includes(k)) ? [] : keys
}

/**
 * Which groups of a list are folded, remembered on this device per `scope` (a list grouped by project keeps its
 * own set from the same list grouped by priority). Keys that are no longer on screen stay folded for when they return.
 */
export function useCollapsed(scope: string) {
  const key = `norte.collapsed.${scope}`
  const [state, setState] = useState(() => ({ key, list: read(key) }))
  // A new scope (the grouping changed) reads its own set, during render so nothing flashes open.
  const list = state.key === key ? state.list : read(key)
  if (state.key !== key) setState({ key, list })
  const save = (next: string[]) => {
    setState({ key, list: next })
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      // Private mode or a full store: it still folds for this visit.
    }
  }
  return {
    has: (k: string) => list.includes(k),
    toggle: (k: string) => save(list.includes(k) ? list.filter((x) => x !== k) : [...list, k]),
    /** True when every one of `keys` is folded. */
    all: (keys: string[]) => keys.length > 0 && keys.every((k) => list.includes(k)),
    toggleAll: (keys: string[]) => save(toggleAll(list, keys)),
  }
}
