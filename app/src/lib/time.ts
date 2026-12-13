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

/** Snooze presets for "Not now". */
export function snoozeOptions(now = new Date()) {
  const at = (d: Date, h: number) => {
    const x = new Date(d)
    x.setHours(h, 0, 0, 0)
    return x
  }
  const tonight = at(now, 19)
  const tomorrow = at(new Date(now.getTime() + 86_400_000), 9)
  const saturday = (() => {
    const x = at(now, 10)
    const add = (6 - x.getDay() + 7) % 7 || 7
    x.setDate(x.getDate() + add)
    return x
  })()
  const nextWeek = (() => {
    const x = at(now, 9)
    const add = (1 - x.getDay() + 7) % 7 || 7
    x.setDate(x.getDate() + add)
    return x
  })()
  const opts = [
    { label: "Tonight", until: tonight.getTime() },
    { label: "Tomorrow morning", until: tomorrow.getTime() },
    { label: "This weekend", until: saturday.getTime() },
    { label: "Next week", until: nextWeek.getTime() },
  ]
  return opts.filter((o) => o.until > now.getTime() + 30 * 60_000)
}
