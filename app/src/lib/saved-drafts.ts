// Unsent text, kept on this phone so switching cards or reloading doesn't lose it.
// Separate from drafts.ts, which holds sends that failed (in memory, for the queue). Both can exist for one card.
// Every storage call is wrapped: without storage the app works, it just doesn't remember.

const PREFIX = "norte:draft:"
const MAX_AGE = 30 * 24 * 60 * 60 * 1000

const OWNER_KEY = "norte:draft-owner"
// Who the drafts on this device belong to. Nothing is read or saved until the app knows who is signed in.
let owner: string | null = null
// Keys discarded (sent, answered, snoozed) and not edited since: a form closing must not write them back.
const discarded = new Set<string>()
// After sign-out nothing more is saved for the rest of this page's life.
let locked = false

/** Call with the signed-in person's email (null in local dev). A different person than last time: every saved draft goes. */
export function setDraftOwner(email: string | null) {
  let h = 5381
  for (const c of email ?? "dev") h = ((h << 5) + h + c.charCodeAt(0)) | 0
  const tag = String(h >>> 0)
  if (owner === tag) return
  owner = tag
  discarded.clear()
  try {
    if (localStorage.getItem(OWNER_KEY) !== tag) {
      removeAll()
      localStorage.setItem(OWNER_KEY, tag)
    }
  } catch {
    // No storage: nothing is saved anyway.
  }
}

/** The user edited this box again, so it may be saved again. */
export const allowDraft = (key: string) => void discarded.delete(key)

export type SavedDraft = { text?: string; mode?: "ask" | "note"; picked?: string | null; at: number }

export const draftKey = {
  card: (id: number) => `card:${id}`,
  cardNote: (id: number) => `cardnote:${id}`,
  thread: (id: number | string) => `thread:${id}`,
  comment: (id: number) => `comment:${id}`,
}

const parse = (raw: string | null, now: number): SavedDraft | null => {
  if (!raw) return null
  try {
    const v = JSON.parse(raw)
    if (!v || typeof v !== "object" || typeof v.at !== "number" || now - v.at > MAX_AGE) return null
    const d: SavedDraft = { at: v.at }
    if (typeof v.text === "string" && v.text) d.text = v.text
    if (v.mode === "ask" || v.mode === "note") d.mode = v.mode
    if (typeof v.picked === "string" && v.picked) d.picked = v.picked
    return d.text || d.picked || d.mode ? d : null
  } catch {
    return null
  }
}

export function loadDraft(key: string, now = Date.now()): SavedDraft | null {
  if (!owner || locked) return null
  try {
    return parse(localStorage.getItem(PREFIX + key), now)
  } catch {
    return null
  }
}

export function discardDraft(key: string) {
  discarded.add(key)
  try {
    localStorage.removeItem(PREFIX + key)
  } catch {
    // No storage: nothing was saved.
  }
}

/** Merge `patch` into the saved draft. A draft with no text, no pick and no mode is removed. Writes nothing if nothing changed. */
export function saveDraft(key: string, patch: { text?: string; mode?: "reply" | "ask" | "note"; picked?: string | null }, now = Date.now()) {
  if (!owner || locked || discarded.has(key)) return
  try {
    const cur = loadDraft(key, now)
    const next: SavedDraft = { at: now }
    const text = "text" in patch ? patch.text : cur?.text
    const mode = "mode" in patch ? patch.mode : cur?.mode
    const picked = "picked" in patch ? patch.picked : cur?.picked
    if (text?.trim()) next.text = text
    if (mode === "ask" || mode === "note") next.mode = mode
    if (picked) next.picked = picked
    if (!next.text && !next.picked && !next.mode) return discardDraft(key)
    if (cur && cur.text === next.text && cur.mode === next.mode && cur.picked === next.picked) return
    localStorage.setItem(PREFIX + key, JSON.stringify(next))
  } catch {
    // Storage full or blocked: the text lives until the page closes.
  }
}

function removeAll() {
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(PREFIX)) keys.push(k)
    }
    keys.forEach((k) => localStorage.removeItem(k))
  } catch {
    // No storage: nothing to clear.
  }
}

/** Every saved draft, on sign-out. Nothing is saved again until the page reloads (a form closing would write its text back). */
export function clearAllDrafts() {
  locked = true
  removeAll()
  try {
    localStorage.removeItem(OWNER_KEY)
  } catch {
    // No storage.
  }
}

/** Drops drafts older than 30 days (and unreadable ones). Runs once when the app loads. */
export function pruneDrafts(now = Date.now()) {
  try {
    const stale: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(PREFIX) && !parse(localStorage.getItem(k), now)) stale.push(k)
    }
    stale.forEach((k) => localStorage.removeItem(k))
  } catch {
    // No storage: nothing to prune.
  }
}
