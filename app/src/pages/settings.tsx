import { useState } from "react"
import type { HugeiconsIconProps } from "@hugeicons/react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, Navigate, useParams, useSearchParams } from "react-router"
import { Add01Icon, Analytics01Icon, ArrowRight01Icon, ChartHistogramIcon, DashboardSpeed02Icon, Copy01Icon, Delete02Icon, InboxIcon, Key01Icon, Mic01Icon, Notification03Icon, PaintBrush01Icon, CompassIcon, PlugSocketIcon, Robot01Icon, UserCircleIcon, UserMultiple02Icon } from "@hugeicons/core-free-icons"
import { DEFAULT_SETTINGS, formatPerHour, MCP_SCOPES, shortAppName, TRANSCRIPTION_MODELS, type Connection, type Settings, type TimeWindow } from "@shared/model"
import { PageHeader } from "@/components/app-shell"
import { PeopleCard, UsageCard as AdminUsageCard } from "@/components/people"
import { ProfileCard, ProfileRow } from "@/components/profile"
import { Icon } from "@/components/icons"
import { McpAddress, mcpUrl } from "@/components/mcp-address"
import { openWelcome } from "@/lib/welcome"
import { useTheme } from "@/components/theme-provider"
import { VoicePicker } from "@/components/voice-picker"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { api, useMe, useSaveSettings, useSettings, useVoiceUsage } from "@/lib/api"
import { DEFAULT_VOICE_MODEL, VOICE_MODELS, voiceModelOf } from "@shared/voice"
import { analyticsConfigured, analyticsOn, setAnalyticsOn } from "@/lib/analytics"
import { currentSubscription, disablePush, enablePush, pushSupported } from "@/lib/push"
import { HAPTICS, hapticsSupported } from "@/lib/haptics"
import { ago } from "@/lib/time"
import { StatsPage } from "@/pages/stats"

const MODES: { value: Settings["notifyMode"]; label: string; hint: string }[] = [
  { value: "digest", label: "Digest", hint: "A short note at the times below, only if something is waiting." },
  { value: "hourly", label: "Hourly", hint: "At most once an hour, inside your free windows." },
  { value: "every", label: "Every card", hint: "Each new card, inside your free windows." },
  { value: "off", label: "Off", hint: "Nothing. You come and look when you like." },
]
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]

/** The sections of Settings. Phone: a list that opens one section per page. Desktop: the same list on the left. */
export const SETTINGS_SECTIONS = [
  { id: "profile", label: "Profile", icon: UserCircleIcon },
  { id: "notifications", label: "Notifications", icon: Notification03Icon },
  { id: "voice", label: "Voice", icon: Mic01Icon },
  { id: "cards", label: "Cards", icon: InboxIcon },
  { id: "agents", label: "Agents and keys", icon: Robot01Icon },
  { id: "stats", label: "Stats", icon: ChartHistogramIcon },
  { id: "analytics", label: "Usage analytics", icon: Analytics01Icon },
  { id: "appearance", label: "Appearance", icon: PaintBrush01Icon },
  { id: "people", label: "People", icon: UserMultiple02Icon },
  { id: "usage", label: "Usage", icon: DashboardSpeed02Icon },
] as const satisfies readonly { id: string; label: string; icon: HugeiconsIconProps["icon"] }[]
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["id"]

/** Sections only the admin sees (#88, #192). They sit together, last, under "Admin". */
export const ADMIN_SECTIONS: readonly SettingsSection[] = ["people", "usage"]

/** The sections this person sees: the Admin group is the admin's. */
export function useSettingsSections() {
  const admin = !!useMe().data?.isAdmin
  return SETTINGS_SECTIONS.filter((s) => admin || !ADMIN_SECTIONS.includes(s.id))
}

/** How the phone list groups the sections, like the Settings app on a phone. Your profile sits above them all. */
const GROUPS: { label?: string; ids: SettingsSection[] }[] = [
  { ids: ["notifications", "voice", "cards"] },
  { ids: ["agents", "stats", "analytics"] },
  { ids: ["appearance"] },
  { label: "Admin", ids: ADMIN_SECTIONS.slice() },
]

/** Old section ids that moved: Account became Profile (#192). */
const MOVED: Record<string, SettingsSection> = { account: "profile" }

export const settingsSection = (id: string | undefined) => SETTINGS_SECTIONS.find((s) => s.id === (id && MOVED[id] ? MOVED[id] : id))

/** The settings of one section. Every control saves as you change it. */
export function SettingsPage({ section }: { section: SettingsSection }) {
  const { data: s, isLoading } = useSettings()
  const save = useSaveSettings()
  const set = (patch: Partial<Settings>) => save.mutate(patch, { onError: (e) => toast.add({ title: "Not saved", description: e.message, type: "error" }) })

  if (section === "stats") return <StatsPage embedded />
  if (section === "analytics") return <UsageCard />
  if (section === "appearance") return <AppearanceCard />
  if (section === "profile") return <ProfileCard />
  if (section === "people") return <PeopleCard />
  if (section === "usage") return <AdminUsageCard />
  if (section === "agents")
    return (
      <>
        <ConnectedAppsCard />
        <AgentsCard />
      </>
    )
  if (isLoading || !s) return <Skeleton className="h-96 w-full rounded-3xl" />
  if (section === "notifications")
    return (
      <>
        <NotificationsCard s={s} set={set} />
        <PushCard />
      </>
    )
  if (section === "voice")
    return (
      <>
        <VoiceCard s={s} set={set} />
        <CallsCard s={s} set={set} />
      </>
    )
  return <CardsCard s={s} set={set} />
}

/** `/settings` on a phone: short groups of sections. `/settings/<section>` opens one, with a way back. */
export function PhoneSettings() {
  const { section: id } = useParams()
  const [params] = useSearchParams()
  // Older links used `/settings?section=voice`.
  const legacy = settingsSection(params.get("section") ?? undefined)
  if (id === undefined && legacy) return <Navigate to={`/settings/${legacy.id}`} replace />
  if (id === undefined) return <SettingsList />
  const section = settingsSection(id)
  if (!section) return <Navigate to="/settings" replace />
  if (section.id !== id) return <Navigate to={`/settings/${section.id}`} replace />
  return (
    <div className="flex flex-col gap-4">
      <PageHeader back={{ to: "/settings", label: "Settings" }} title={section.label} />
      <SettingsPage section={section.id} />
    </div>
  )
}

function SettingsList() {
  const { data: s } = useSettings()
  const shown = new Set(useSettingsSections().map((r) => r.id))
  const { theme } = useTheme()
  const value: Partial<Record<SettingsSection, string>> = {
    notifications: s && MODES.find((m) => m.value === s.notifyMode)?.label,
    appearance: theme[0].toUpperCase() + theme.slice(1),
  }
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Settings" />
      <ProfileRow />
      {GROUPS.map((g) => ({ ...g, ids: g.ids.filter((id) => shown.has(id)) })).filter((g) => g.ids.length > 0).map(({ label, ids }) => (
        <section key={ids[0]} aria-label={label} className="flex flex-col gap-2">
          {label && <h2 className="px-1 text-sm font-semibold text-muted-foreground">{label}</h2>}
          <div className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
          {ids.map((id) => {
            const row = settingsSection(id)!
            return (
              <Link key={id} to={`/settings/${id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted active:bg-muted">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand dark:bg-brand/20">
                  <Icon icon={row.icon} size={18} />
                </span>
                <span className="min-w-0 flex-1 truncate font-semibold">{row.label}</span>
                {value[id] && <span className="shrink-0 text-sm text-muted-foreground">{value[id]}</span>}
                <Icon icon={ArrowRight01Icon} size={18} className="shrink-0 text-muted-foreground" />
              </Link>
            )
          })}
          {ids.includes("appearance") && (
            <button type="button" onClick={openWelcome} className="flex min-h-14 items-center gap-3 px-4 py-2.5 text-left transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted active:bg-muted">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand dark:bg-brand/20">
                <Icon icon={CompassIcon} size={18} />
              </span>
              <span className="min-w-0 flex-1 truncate font-semibold">Welcome tour</span>
              <Icon icon={ArrowRight01Icon} size={18} className="shrink-0 text-muted-foreground" />
            </button>
          )}
          </div>
        </section>
      ))}
    </div>
  )
}

type CardProps = { s: Settings; set: (p: Partial<Settings>) => void }

function NotificationsCard({ s, set }: CardProps) {
  const mode = MODES.find((m) => m.value === s.notifyMode)!
  const updateWindow = (i: number, patch: Partial<TimeWindow>) => set({ windows: s.windows.map((w, j) => (j === i ? { ...w, ...patch } : w)) })

  return (
    <Card>
      <CardHeader>
        <CardTitle>When Norte reaches you</CardTitle>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field>
            <FieldLabel>Notifications</FieldLabel>
            <ToggleGroup variant="outline" size="sm" value={[s.notifyMode]} onValueChange={(v) => v[0] && set({ notifyMode: v[0] as Settings["notifyMode"] })}>
              {MODES.map((m) => (
                <ToggleGroupItem key={m.value} value={m.value}>
                  {m.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <FieldDescription>{mode.hint}</FieldDescription>
          </Field>

          {s.notifyMode === "digest" && (
            <Field>
              <FieldLabel>Digest times</FieldLabel>
              <div className="flex flex-wrap items-center gap-2">
                {s.digestTimes.map((t, i) => (
                  <div key={i} className="flex items-center gap-1">
                    <Input
                      type="time"
                      className="w-36"
                      value={t}
                      onChange={(e) => set({ digestTimes: s.digestTimes.map((x, j) => (j === i ? e.target.value : x)) })}
                    />
                    <Button variant="ghost" size="icon-sm" aria-label="Remove time" onClick={() => set({ digestTimes: s.digestTimes.filter((_, j) => j !== i) })}>
                      <Icon icon={Delete02Icon} />
                    </Button>
                  </div>
                ))}
                <Button variant="outline" size="sm" onClick={() => set({ digestTimes: [...s.digestTimes, "13:00"] })}>
                  <Icon icon={Add01Icon} data-icon="inline-start" />
                  Add time
                </Button>
              </div>
            </Field>
          )}

          <FieldSeparator />

          <Field>
            <FieldLabel>Free windows</FieldLabel>
            <FieldDescription>When you're usually free, e.g. weekday evenings. Hourly and every-card notes only arrive inside these. Empty means any time outside quiet hours.</FieldDescription>
            <div className="flex flex-col gap-3">
              {s.windows.map((w, i) => (
                <div key={i} className="flex flex-col gap-2 rounded-xl border p-3">
                  <div className="flex items-center gap-2">
                    <Input type="time" className="min-w-0 flex-1" value={w.start} onChange={(e) => updateWindow(i, { start: e.target.value })} />
                    <span className="text-sm text-muted-foreground">to</span>
                    <Input type="time" className="min-w-0 flex-1" value={w.end} onChange={(e) => updateWindow(i, { end: e.target.value })} />
                    <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Remove window" onClick={() => set({ windows: s.windows.filter((_, j) => j !== i) })}>
                      <Icon icon={Delete02Icon} />
                    </Button>
                  </div>
                  <ToggleGroup multiple variant="outline" size="sm" spacing={1} value={w.days.map(String)} onValueChange={(v) => updateWindow(i, { days: (v as string[]).map(Number).sort() })}>
                    {DAYS.map((d, n) => (
                      <ToggleGroupItem key={d} value={String(n)} className="px-2">
                        {d}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>
              ))}
              <Button variant="outline" size="sm" className="self-start" onClick={() => set({ windows: [...s.windows, { start: "19:00", end: "22:00", days: [1, 2, 3, 4, 5] }] })}>
                <Icon icon={Add01Icon} data-icon="inline-start" />
                Add a window
              </Button>
            </div>
          </Field>

          <FieldSeparator />

          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="quiet">Quiet hours</FieldLabel>
              <FieldDescription>Nothing at all in this time, not even interruptions.</FieldDescription>
            </FieldContent>
            <Switch id="quiet" checked={!!s.quietHours} onCheckedChange={(v) => set({ quietHours: v ? { start: "23:00", end: "08:00" } : null })} />
          </Field>
          {s.quietHours && (
            <div className="-mt-3 flex items-center gap-2">
              <Input type="time" className="w-36" value={s.quietHours.start} onChange={(e) => set({ quietHours: { ...s.quietHours!, start: e.target.value } })} />
              <span className="text-sm text-muted-foreground">to</span>
              <Input type="time" className="w-36" value={s.quietHours.end} onChange={(e) => set({ quietHours: { ...s.quietHours!, end: e.target.value } })} />
            </div>
          )}

          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="interrupt">Interrupt for stopped work</FieldLabel>
              <FieldDescription>If an agent's work is fully stopped on a project you've marked "Interrupt me", tell you right away.</FieldDescription>
            </FieldContent>
            <Switch id="interrupt" checked={s.interruptBlocking} onCheckedChange={(v) => set({ interruptBlocking: v })} />
          </Field>

          <Field>
            <FieldLabel htmlFor="tz">Time zone</FieldLabel>
            <Input id="tz" defaultValue={s.timezone} onBlur={(e) => e.target.value !== s.timezone && set({ timezone: e.target.value })} />
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

function PushCard() {
  const me = useMe()
  const qc = useQueryClient()
  const sub = useQuery({ queryKey: ["push-sub"], queryFn: async () => !!(await currentSubscription()) })
  const fail = (e: Error) => toast.add({ title: "Couldn't do that", description: e.message, type: "error" })
  const enable = useMutation({ mutationFn: () => enablePush(me.data!.push.publicKey!), onSuccess: () => qc.invalidateQueries(), onError: fail })
  const disable = useMutation({ mutationFn: disablePush, onSuccess: () => qc.invalidateQueries(), onError: fail })
  const test = useMutation({
    mutationFn: () => api<{ sent: number }>("/push/test", { method: "POST" }),
    onSuccess: (r) => toast.add({ title: r.sent ? "Sent" : "No devices", description: r.sent ? "Check your notifications." : "Turn notifications on first." }),
    onError: fail,
  })
  const configured = me.data?.push.configured

  return (
    <Card>
      <CardHeader>
        <CardTitle>This device</CardTitle>
        <CardDescription>
          {me.data ? `Notifications reach ${me.data.push.devices === 1 ? "one device" : `${me.data.push.devices} devices`}.` : ""} On Android, install Norte from the browser menu (Add to Home screen) first.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {!pushSupported() ? (
          <Alert>
            <AlertTitle>This browser can't receive notifications</AlertTitle>
            <AlertDescription>Open Norte in Chrome on your phone, or install it as an app.</AlertDescription>
          </Alert>
        ) : !configured ? (
          <Alert>
            <AlertTitle>Push isn't set up on the server</AlertTitle>
            <AlertDescription>Run `npm run vapid` and add the keys to .dev.vars (see docs/RUNNING.md).</AlertDescription>
          </Alert>
        ) : (
          <div className="flex flex-wrap gap-2">
            {sub.data ? (
              <Button variant="outline" disabled={disable.isPending} onClick={() => disable.mutate()}>
                Turn off here
              </Button>
            ) : (
              <Button disabled={enable.isPending} onClick={() => enable.mutate()}>
                Notify this device
              </Button>
            )}
            <Button variant="outline" disabled={test.isPending} onClick={() => test.mutate()}>
              Send a test
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

const EXPIRY = [1, 3, 7, 14, 30]

function CardsCard({ s, set }: CardProps) {
  const motionItems = [
    { value: "system", label: "System" },
    { value: "reduced", label: "Reduced" },
    { value: "full", label: "Full" },
  ]
  const expiryItems = EXPIRY.map((d) => ({ value: String(d), label: d === 1 ? "1 day" : `${d} days` }))
  return (
    <Card>
      <CardContent>
        <FieldGroup>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="advance">Go to the next card after you answer</FieldLabel>
              <FieldDescription>After you answer, snooze or ask for more, Norte opens the next waiting card. Off means you stay on the card and choose when to move on.</FieldDescription>
            </FieldContent>
            <Switch id="advance" checked={s.autoAdvance} onCheckedChange={(v) => set({ autoAdvance: v })} />
          </Field>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="swipes">Swipe gestures</FieldLabel>
              <FieldDescription>In Focus on a phone, swipe a card left to skip it or right to snooze it until tomorrow. The Skip button always works.</FieldDescription>
            </FieldContent>
            <Switch id="swipes" checked={s.swipeGestures} onCheckedChange={(v) => set({ swipeGestures: v })} />
          </Field>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="sounds">Sounds</FieldLabel>
              <FieldDescription>A soft sound when you answer, snooze, send a note, and on calls.</FieldDescription>
            </FieldContent>
            <Switch id="sounds" checked={s.sounds} onCheckedChange={(v) => set({ sounds: v })} />
          </Field>
          {/* Only where the phone can vibrate (Android): iOS Safari has no vibration, and a switch that does nothing is noise. */}
          {hapticsSupported() && (
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="haptics">Haptics</FieldLabel>
                <FieldDescription>A short vibration when you swipe, answer or snooze.</FieldDescription>
              </FieldContent>
              <Switch
                id="haptics"
                checked={s.haptics}
                onCheckedChange={(v) => {
                  set({ haptics: v })
                  // Felt at once: the setting itself reaches <Feel /> a moment later.
                  if (v) navigator.vibrate?.(HAPTICS.done)
                }}
              />
            </Field>
          )}
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel>Motion</FieldLabel>
              <FieldDescription>How cards move after you send. System follows your phone. Reduced uses a short fade instead of sliding.</FieldDescription>
            </FieldContent>
            <Select items={motionItems} value={s.motion} onValueChange={(v) => set({ motion: v as Settings["motion"] })}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {motionItems.map((i) => (
                    <SelectItem key={i.value} value={i.value}>
                      {i.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel>Default wait</FieldLabel>
              <FieldDescription>If an agent doesn't set a date, how long a card waits before its default applies.</FieldDescription>
            </FieldContent>
            <Select items={expiryItems} value={String(s.defaultExpiryDays)} onValueChange={(v) => set({ defaultExpiryDays: Number(v) })}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {expiryItems.map((i) => (
                    <SelectItem key={i.value} value={i.value}>
                      {i.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

const languageItems = [
  { value: "auto", label: "Auto (English or Spanish)" },
  { value: "en", label: "English" },
  { value: "es", label: "Spanish" },
]
const modelItems = TRANSCRIPTION_MODELS.map((m) => ({ value: m.id, label: `${m.label} · ${formatPerHour(m.perHour)}` }))

function VoiceCard({ s, set }: CardProps) {
  const me = useMe()
  return (
    <Card>
      <CardHeader>
        <CardTitle>Voice notes</CardTitle>
        <CardDescription>Transcribed with OpenRouter, then the audio is thrown away. You always see the text before it's sent.</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          {me.data && !me.data.transcription && (
            <Alert>
              <AlertTitle>No OpenRouter key yet</AlertTitle>
              <AlertDescription>Add OPENROUTER_API_KEY to .dev.vars. Until then, the mic button explains this and typing works as normal.</AlertDescription>
            </Alert>
          )}
          <Field>
            <FieldLabel htmlFor="model">
              Model <Badge variant="secondary">Admin</Badge>
            </FieldLabel>
            <Select items={modelItems} value={s.transcriptionModel} onValueChange={(v) => v && v !== s.transcriptionModel && set({ transcriptionModel: v })}>
              <SelectTrigger id="model" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {TRANSCRIPTION_MODELS.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.label} · {formatPerHour(m.perHour)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <FieldDescription>Prices are per hour of audio. A ten-second note costs a fraction of a cent on any of them.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="lang">Language</FieldLabel>
            <Select items={languageItems} value={s.transcriptionLanguage || "auto"} onValueChange={(v) => v && set({ transcriptionLanguage: v === "auto" ? "" : v })}>
              <SelectTrigger id="lang" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {languageItems.map((l) => (
                    <SelectItem key={l.value} value={l.value}>
                      {l.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

const CAPS = [10, 20, 30, 45, 60, 90]

function CallsCard({ s, set }: CardProps) {
  const me = useMe()
  const usage = useVoiceUsage()
  // Calls spend the admin's key: anyone else can only pick up to the default (#88).
  const caps = me.data?.isAdmin ? CAPS : CAPS.filter((m) => m <= DEFAULT_SETTINGS.voiceDailyMinutes)
  const capItems = (caps.includes(s.voiceDailyMinutes) ? caps : [...caps, s.voiceDailyMinutes].sort((a, b) => a - b)).map((m) => ({ value: String(m), label: `${m} minutes` }))
  const callModelItems = VOICE_MODELS.map((m) => ({ value: m.id, label: m.label }))
  const model = voiceModelOf(s.voiceModel)
  const perMin = usage.data?.costPerMinute
  const used = usage.data ? Math.round(usage.data.usedSeconds / 60) : 0
  return (
    <Card>
      <CardHeader>
        <CardTitle>Voice calls</CardTitle>
        <CardDescription>Talk to Norte hands-free. Audio goes straight from your phone to OpenAI's realtime model and isn't kept.</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          {me.data && !me.data.voiceCalls && (
            <Alert>
              <AlertTitle>No OpenAI key yet</AlertTitle>
              <AlertDescription>Add OPENAI_API_KEY to .dev.vars, or as a Worker secret. The key stays on the server.</AlertDescription>
            </Alert>
          )}
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="calls-on">Calls on</FieldLabel>
              <FieldDescription>Shows the Call button on Home.</FieldDescription>
            </FieldContent>
            <Switch id="calls-on" checked={s.voiceEnabled} onCheckedChange={(v) => set({ voiceEnabled: v })} />
          </Field>
          <Field>
            <FieldContent>
              <FieldLabel>Voice</FieldLabel>
              <FieldDescription>Takes effect on the next call.</FieldDescription>
            </FieldContent>
            <VoicePicker value={s.voiceName} onChange={(v) => set({ voiceName: v })} />
          </Field>
          {me.data?.isAdmin && (
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel>
                  Model <Badge variant="secondary">Admin</Badge>
                </FieldLabel>
                <FieldDescription>
                  {model.id === DEFAULT_VOICE_MODEL
                    ? "Mini is the default. Try Full to compare by ear."
                    : `Full follows rules more reliably and costs about ${Math.round(model.baselinePerMin / voiceModelOf(DEFAULT_VOICE_MODEL).baselinePerMin)}x more: about $${model.baselinePerMin.toFixed(2)} a minute, Mini about $${voiceModelOf(DEFAULT_VOICE_MODEL).baselinePerMin.toFixed(2)}.`}{" "}
                  Takes effect on the next call.
                </FieldDescription>
              </FieldContent>
              <Select items={callModelItems} value={model.id} onValueChange={(v) => v && set({ voiceModel: v })}>
                <SelectTrigger className="w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {callModelItems.map((i) => (
                      <SelectItem key={i.value} value={i.value}>
                        {i.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel>Daily limit</FieldLabel>
              <FieldDescription>
                The server refuses new calls past this. {used} min used today.
                {perMin !== undefined &&
                  ` About $${perMin.toFixed(3)} a minute${usage.data?.measured ? ", measured from your calls" : " (an estimate until you've made a call)"}, so a full day is about $${(perMin * s.voiceDailyMinutes).toFixed(2)}.`}
              </FieldDescription>
            </FieldContent>
            <Select items={capItems} value={String(s.voiceDailyMinutes)} onValueChange={(v) => set({ voiceDailyMinutes: Number(v) })}>
              <SelectTrigger className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {capItems.map((i) => (
                    <SelectItem key={i.value} value={i.value}>
                      {i.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <p className="text-xs text-muted-foreground">Language follows you: English by default, Spanish if you speak it.</p>
        </FieldGroup>
      </CardContent>
    </Card>
  )
}

type Token = { id: number; name: string; createdAt: number; lastUsedAt: number | null; revokedAt: number | null }

function AgentsCard() {
  const qc = useQueryClient()
  const tokens = useQuery({ queryKey: ["tokens"], queryFn: () => api<Token[]>("/tokens") })
  const [name, setName] = useState("")
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null)
  const create = useMutation({
    mutationFn: (n: string) => api<{ token: string }>("/tokens", { method: "POST", json: { name: n } }),
    onSuccess: (r, n) => {
      setCreated({ name: n, token: r.token })
      setName("")
      qc.invalidateQueries({ queryKey: ["tokens"] })
    },
  })
  const revoke = useMutation({ mutationFn: (id: number) => api(`/tokens/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["tokens"] }) })
  const origin = typeof window !== "undefined" ? window.location.origin : ""

  return (
    <Card>
      <CardHeader>
        <CardTitle>Keys</CardTitle>
        <CardDescription>For agents that can't sign in. One key per machine, sent as a bearer header.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex gap-2">
          <Input placeholder="Machine name, e.g. laptop" value={name} onChange={(e) => setName(e.target.value)} />
          <Button disabled={!name.trim() || create.isPending} onClick={() => create.mutate(name.trim())}>
            Create key
          </Button>
        </div>

        {created && <NewToken name={created.name} token={created.token} origin={origin} onDone={() => setCreated(null)} />}

        <div className="flex flex-col gap-2">
          {tokens.data?.map((t) => (
            <Item key={t.id} variant="outline" size="sm">
              <ItemMedia variant="icon">
                <Icon icon={Key01Icon} />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>
                  {t.name}
                  {t.revokedAt && <Badge variant="outline">Revoked</Badge>}
                </ItemTitle>
                <ItemDescription>{t.lastUsedAt ? `Last used ${ago(t.lastUsedAt)}` : "Not used yet"}</ItemDescription>
              </ItemContent>
              {!t.revokedAt && (
                <ItemActions>
                  <Button variant="ghost" size="sm" onClick={() => revoke.mutate(t.id)}>
                    Revoke
                  </Button>
                </ItemActions>
              )}
            </Item>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

/** How to add Norte to an agent by sign-in: the address goes in, the agent opens Norte's consent page, you tap Allow. */
const SIGN_IN_COMMANDS = (url: string) => [
  { label: "Claude Code", text: `claude mcp add --scope user --transport http norte ${url}`, then: "Then /mcp, norte, Authenticate." },
  { label: "Codex", text: `codex mcp add norte --url ${url}`, then: "Then codex mcp login norte." },
]

/**
 * The main way in (#210): agents and apps that sign in with OAuth, like Claude Code, Claude.ai and ChatGPT (#85).
 * Revoking is instant: the row goes first, the server catches up.
 */
function ConnectedAppsCard() {
  const qc = useQueryClient()
  const key = ["connections"]
  const apps = useQuery({ queryKey: key, queryFn: () => api<Connection[]>("/connections") })
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/connections/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: key })
      const before = qc.getQueryData<Connection[]>(key)
      qc.setQueryData<Connection[]>(key, (cur) => cur?.filter((c) => c.id !== id))
      return { before }
    },
    onError: (e, _id, ctx) => {
      qc.setQueryData(key, ctx?.before)
      toast.add({ title: "Couldn't disconnect it", description: `${e.message} It's back in the list.`, type: "error" })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  })
  const scopeLabel = (id: string) => MCP_SCOPES.find((s) => s.id === id)?.label

  return (
    <Card>
      <CardHeader>
        <CardTitle>Connect an agent</CardTitle>
        <CardDescription>Add this address as an MCP server. The agent opens Norte in your browser; tap Allow. No key to copy.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <McpAddress />
        <details className="group/cmd">
          <summary className="flex h-8 w-fit cursor-pointer list-none items-center gap-1 rounded-md text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
            Commands
            <Icon icon={ArrowRight01Icon} size={16} className="transition-transform duration-150 group-open/cmd:rotate-90" />
          </summary>
          <div className="flex flex-col gap-3 pt-2">
            {SIGN_IN_COMMANDS(mcpUrl()).map((s) => (
              <div key={s.label} className="flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{s.label}</span>
                  <Button variant="ghost" size="sm" onClick={() => navigator.clipboard.writeText(s.text).then(() => toast.add({ title: "Copied" }))}>
                    <Icon icon={Copy01Icon} data-icon="inline-start" />
                    Copy
                  </Button>
                </div>
                <pre className="rounded-lg bg-muted p-2 font-mono text-xs break-all whitespace-pre-wrap">{s.text}</pre>
                <p className="text-xs text-muted-foreground">{s.then}</p>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">Claude.ai and ChatGPT: add a custom connector with the address.</p>
          </div>
        </details>
        {apps.data?.length === 0 && <p className="text-sm text-muted-foreground">Nothing connected yet.</p>}
        <div className="flex flex-col gap-2">
          {apps.data?.map((c) => {
            const scopes = c.scopes.map(scopeLabel).filter(Boolean)
            return (
              <Item key={c.id} variant="outline" size="sm">
                <ItemMedia variant="icon">
                  <Icon icon={PlugSocketIcon} />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>{shortAppName(c.name)}</ItemTitle>
                  <ItemDescription className="line-clamp-none">
                    {scopes.length ? scopes.join(" · ") : "No access"}
                    <br />
                    {c.lastUsedAt ? `Last used ${ago(c.lastUsedAt)}` : `Connected ${ago(c.connectedAt)}, not used yet`}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button variant="ghost" size="sm" onClick={() => revoke.mutate(c.id)}>
                    Revoke
                  </Button>
                </ItemActions>
              </Item>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

function NewToken({ name, token, origin, onDone }: { name: string; token: string; origin: string; onDone: () => void }) {
  const claude = `claude mcp add --scope user --transport http norte ${origin}/mcp --header "Authorization: Bearer ${token}"`
  const codex = `# add to ~/.codex/config.toml\n[mcp_servers.norte]\nurl = "${origin}/mcp"\nhttp_headers = { Authorization = "Bearer ${token}" }`
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.add({ title: "Copied" }))
  return (
    <Alert>
      <AlertTitle>Key for {name}. Copy it now; it isn't shown again.</AlertTitle>
      <AlertDescription className="flex min-w-0 flex-col gap-3">
        {[
          { label: "Claude Code", text: claude },
          { label: "Codex", text: codex },
        ].map((s) => (
          <div key={s.label} className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="font-medium text-foreground">{s.label}</span>
              <Button variant="ghost" size="sm" onClick={() => copy(s.text)}>
                <Icon icon={Copy01Icon} data-icon="inline-start" />
                Copy
              </Button>
            </div>
            <pre className="rounded-lg bg-muted p-2 font-mono text-xs break-all whitespace-pre-wrap text-foreground">{s.text}</pre>
          </div>
        ))}
        <span>Then add the Norte skill so agents know when to ask and check: see skills/norte in the repo.</span>
        <Button variant="outline" size="sm" className="self-start" onClick={onDone}>
          Done, I copied it
        </Button>
      </AlertDescription>
    </Alert>
  )
}

function AppearanceCard() {
  const { theme, setTheme } = useTheme()
  return (
    <Card>
      <CardContent>
        <ToggleGroup variant="outline" size="sm" value={[theme]} onValueChange={(v) => v[0] && setTheme(v[0] as typeof theme)}>
          <ToggleGroupItem value="system">System</ToggleGroupItem>
          <ToggleGroupItem value="light">Light</ToggleGroupItem>
          <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
        </ToggleGroup>
      </CardContent>
    </Card>
  )
}

/** Product analytics. The choice lives on this device, so it applies the moment you flip it. */
function UsageCard() {
  const [on, setOn] = useState(() => !analyticsConfigured() || analyticsOn())
  const configured = analyticsConfigured()
  return (
    <Card>
      <CardHeader>
        <CardDescription>
          {configured
            ? "Counts which features get used, to help build Norte. Only ids and kinds are sent: never card text, notes, names or emails."
            : "Not set up in this build, so nothing is sent."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor="analytics">Share usage</FieldLabel>
            <FieldDescription>Off stops everything at once. Saved on this device.</FieldDescription>
          </FieldContent>
          <Switch
            id="analytics"
            checked={configured && on}
            disabled={!configured}
            onCheckedChange={(v) => {
              setOn(v)
              setAnalyticsOn(v)
            }}
          />
        </Field>
      </CardContent>
    </Card>
  )
}
