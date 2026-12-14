const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" })

export function ago(ms: number, now = Date.now()) {
  const diff = ms - now
  const abs = Math.abs(diff)
  const min = 60_000
  const hour = 60 * min
  const day = 24 * hour
  if (abs < min) return "just now"
  if (abs < hour) return rtf.format(Math.round(diff / min), "minute")
  if (abs < day) return rtf.format(Math.round(diff / hour), "hour")
  if (abs < 14 * day) return rtf.format(Math.round(diff / day), "day")
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" })
}

/** The same moment as a compact figure for tight rows: now, 12m, 2h, 1d, 3w, 5mo, 2y. */
export function agoShort(ms: number, now = Date.now()) {
  const min = Math.floor(Math.abs(now - ms) / 60_000)
  if (min < 1) return "now"
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}h`
  const d = Math.floor(h / 24)
  if (d < 14) return `${d}d`
  if (d < 60) return `${Math.floor(d / 7)}w`
  if (d < 365) return `${Math.floor(d / 30)}mo`
  return `${Math.floor(d / 365)}y`
}

export function when(ms: number) {
  return new Date(ms).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

export function greeting(d = new Date()) {
  const h = d.getHours()
  if (h < 5) return "Still up?"
  if (h < 12) return "Good morning"
  if (h < 19) return "Good afternoon"
  return "Good evening"
}

/** The two one-tap snoozes: tomorrow 9:00 and next Monday 9:00, local time. */
export function snoozeQuick(now = new Date()) {
  const at = (d: Date, h: number) => {
    const x = new Date(d)
    x.setHours(h, 0, 0, 0)
    return x
  }
  const tomorrow = at(now, 9)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const monday = at(now, 9)
  // Sunday would give tomorrow; "next week" means the Monday after, 8 days out.
  monday.setDate(monday.getDate() + (monday.getDay() === 0 ? 8 : (1 - monday.getDay() + 7) % 7 || 7))
  return [
    { label: "Tomorrow", until: tomorrow.getTime() },
    { label: "Next week", until: monday.getTime() },
  ]
}

/** Value for a datetime-local input. */
export function toLocalInput(ms: number) {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

/** What the one-tap snooze on Browse does for now: a day. Later this can be a per-project setting. */
export const DEFAULT_SNOOZE_MS = 24 * 60 * 60 * 1000

/** Snooze choices for the long-press menu: Later today (+3h, only if that is still today), Tomorrow, Next week. */
export function snoozeOptions(now = new Date()) {
  const later = new Date(now.getTime() + 3 * 60 * 60 * 1000)
  const today = later.getDate() === now.getDate() ? [{ label: "Later today", until: later.getTime() }] : []
  return [...today, ...snoozeQuick(now)]
}
