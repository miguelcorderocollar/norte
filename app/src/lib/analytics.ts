/**
 * Product analytics (PostHog, EU). One helper: `track(event, props)`.
 *
 * - No `VITE_POSTHOG_KEY` at build time: nothing loads and nothing is sent.
 * - Switched off in Settings (kept on this device): nothing loads and nothing is sent.
 * - posthog-js is a dynamic import, so it never touches the main chunk.
 * - Properties are ids, kinds and counts only. Never card text, note text, emails or names.
 */

export type EventName =
  | "page_view"
  | "card_answer"
  | "card_more_info"
  | "card_snooze"
  | "card_decline"
  | "card_note"
  | "card_priority"
  | "swipe"
  | "quick_note"
  | "feedback_added"
  | "search"
  | "call_start"
  | "call_mic_cut"
  | "call_end"
  | "call_action"
  | "settings_changed"

export type Props = Record<string, string | number | boolean | null | undefined>

const OFF_KEY = "norte.analytics"
const DEFAULT_HOST = "https://eu.i.posthog.com"

const key = () => ((import.meta.env.VITE_POSTHOG_KEY as string | undefined) ?? "").trim()
const host = () => ((import.meta.env.VITE_POSTHOG_HOST as string | undefined) ?? "").trim() || DEFAULT_HOST

/** True when this build has a key. Without one, Settings explains there's nothing to switch. */
export const analyticsConfigured = () => key() !== ""

/** On means: a key is set and you haven't switched it off. */
export function analyticsOn(): boolean {
  if (!key()) return false
  try {
    return localStorage.getItem(OFF_KEY) !== "off"
  } catch {
    return true
  }
}

type Client = { capture: (e: string, p?: Props) => void; opt_in_capturing: () => void; opt_out_capturing: () => void; reset: () => void }
let client: Promise<Client | null> | null = null

function load(): Promise<Client | null> {
  client ??= import("posthog-js")
    .then(({ default: posthog }) => {
      posthog.init(key(), {
        api_host: host(),
        person_profiles: "identified_only", // anonymous: no person profile is made, and we never call identify
        autocapture: false,
        capture_pageview: false, // page views are sent by hand, by route pattern
        capture_pageleave: false,
        disable_session_recording: true,
        disable_surveys: true,
        persistence: "localStorage",
      })
      return posthog as unknown as Client
    })
    .catch(() => null) // blocked by an ad blocker or offline: analytics must never break the app
  return client
}

export function track(event: EventName, props?: Props): void {
  if (!analyticsOn()) return
  void load().then((ph) => ph?.capture(event, props))
}

/** The Settings switch. Turning it off also resets the anonymous id and stops an already loaded client. */
export function setAnalyticsOn(on: boolean): void {
  try {
    if (on) localStorage.removeItem(OFF_KEY)
    else localStorage.setItem(OFF_KEY, "off")
  } catch {
    /* private mode: the switch lasts until the page reloads */
  }
  if (!on && client) void client.then((ph) => (ph?.opt_out_capturing(), ph?.reset()))
  else if (on && client) void client.then((ph) => ph?.opt_in_capturing())
}

/** `/cards/12` → `/cards/:id`, so page views group by screen. */
export const routePattern = (pathname: string) => pathname.replace(/\/\d+(?=\/|$)/g, "/:id")
