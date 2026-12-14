import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "react-router"
import { ArrowDown01Icon, GithubIcon, Mail01Icon } from "@hugeicons/core-free-icons"
import type { Invite, Member, PersonDetail, Project } from "@shared/model"
import { Icon } from "@/components/icons"
import { Face } from "@/components/profile"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { api, useMe, useStorage } from "@/lib/api"
import { ago, agoShort } from "@/lib/time"
import { cn } from "@/lib/utils"

// People (#88): the admin invites and removes people; a project's owner shares it.
// Every change shows at once and rolls back with a message if the server says no.
// #192 adds what the admin needs to look after people: last active, projects, today's use, resending invites.

type PeopleData = { people: PersonDetail[]; invites: Invite[] }
const PEOPLE = ["admin-people"]

/** The admin's list of people and invites. People and Usage share it, so moving between them doesn't load again. */
function usePeople() {
  const me = useMe()
  return useQuery({ queryKey: PEOPLE, queryFn: () => api<PeopleData>("/admin/people"), enabled: !!me.data?.isAdmin })
}

/** What the admin typed: an email, or a GitHub login (an @ in front is fine). */
export function readInvite(raw: string): { email: string } | { github: string } | null {
  const v = raw.trim()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { email: v.toLowerCase() }
  const login = v.replace(/^@/, "")
  if (/^[a-z\d][a-z\d-]{0,38}$/i.test(login)) return { github: login.toLowerCase() }
  return null
}

/** The quiet line under a person's name: when they were last here, and how many projects they see. */
export function personLine(p: Pick<PersonDetail, "lastActiveAt" | "projects">, now = Date.now()) {
  const since = p.lastActiveAt === null ? null : agoShort(p.lastActiveAt, now)
  const active = since === null ? "Signed out" : since === "now" ? "Active now" : `Active ${since} ago`
  return `${active} · ${p.projects.length} ${p.projects.length === 1 ? "project" : "projects"}`
}

const minutes = (seconds: number) => Math.round(seconds / 60)

/** Today's use in one line: "4 of 30 min calls · 12 of 100 model uses". */
export function usageLine({ usage: u }: Pick<PersonDetail, "usage">) {
  const calls = u.callsOn ? `${minutes(u.callSeconds)} of ${u.callCapMinutes} min calls` : u.callSeconds > 0 ? `${minutes(u.callSeconds)} min calls (now off)` : "Calls off"
  const models = u.modelCap === null ? `${u.modelCalls} model uses` : `${u.modelCalls} of ${u.modelCap} model uses`
  return `${calls} · ${models}`
}

function ListTitle({ title, count }: { title: string; count?: number }) {
  return (
    <h3 className="px-1 text-sm font-semibold text-muted-foreground">
      {title} {count !== undefined && <span className="tabular-nums">{count}</span>}
    </h3>
  )
}

/** Settings → People, for the admin: invite, pending invites, and everyone, with their details on tap. */
export function PeopleCard() {
  const me = useMe()
  const qc = useQueryClient()
  const data = usePeople()
  const [value, setValue] = useState("")
  const [open, setOpen] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)
  const origin = typeof window !== "undefined" ? window.location.origin : ""

  /** Optimistic: change the list now, put it back if the server refuses. */
  const optimistic = (change: (d: PeopleData) => PeopleData) => async () => {
    await qc.cancelQueries({ queryKey: PEOPLE })
    const before = qc.getQueryData<PeopleData>(PEOPLE)
    if (before) qc.setQueryData<PeopleData>(PEOPLE, change(before))
    return { before }
  }
  const rollback = (title: string) => (e: Error, _v: unknown, ctx?: { before?: PeopleData }) => {
    qc.setQueryData(PEOPLE, ctx?.before)
    toast.add({ title, description: e.message, type: "error" })
  }

  const invite = useMutation({
    mutationFn: (body: { email: string } | { github: string }) => api<{ created: boolean; emailed: boolean }>("/admin/invites", { method: "POST", json: body }),
    onMutate: (body) => {
      const row: Invite = { id: -Date.now(), email: "email" in body ? body.email : null, github: "github" in body ? body.github : null, createdAt: Date.now(), acceptedAt: null }
      return optimistic((d) => ({ ...d, invites: [row, ...d.invites.filter((i) => (i.email ?? i.github) !== (row.email ?? row.github))] }))()
    },
    onSuccess: (r, body) => {
      if ("github" in body) toast.add({ title: `Invited @${body.github}`, description: `They sign in with GitHub at ${origin}.` })
      else toast.add({ title: `Invited ${body.email}`, description: r.emailed ? "An email with the link is on its way." : `The email didn't go out. Send them ${origin}.` })
    },
    onError: rollback("Not invited"),
    onSettled: () => qc.invalidateQueries({ queryKey: PEOPLE }),
  })
  // Resending only sends an email: the toast shows at once, and a failure says so.
  const resend = useMutation({
    mutationFn: (i: Invite) => api<{ emailed: boolean }>(`/admin/invites/${i.id}/resend`, { method: "POST" }),
    onMutate: (i) => {
      toast.add({ title: `Sent again to ${i.email}` })
    },
    onError: (e) => toast.add({ title: "Not sent", description: e.message, type: "error" }),
  })
  const uninvite = useMutation({
    mutationFn: (id: number) => api(`/admin/invites/${id}`, { method: "DELETE" }),
    onMutate: (id) => optimistic((d) => ({ ...d, invites: d.invites.filter((i) => i.id !== id) }))(),
    onError: rollback("Invite not removed"),
    onSettled: () => qc.invalidateQueries({ queryKey: PEOPLE }),
  })
  const remove = useMutation({
    mutationFn: (userId: string) => api<{ stillAllowed: boolean }>(`/admin/people/${encodeURIComponent(userId)}`, { method: "DELETE" }),
    onMutate: (userId) => optimistic((d) => ({ ...d, people: d.people.filter((p) => p.userId !== userId) }))(),
    onSuccess: (r) => {
      if (r.stillAllowed) toast.add({ title: "Removed", description: "Their email is still in ALLOWED_EMAILS, so they can sign in again until it's taken off there." })
    },
    onError: rollback("Not removed"),
    onSettled: () => qc.invalidateQueries({ queryKey: PEOPLE }),
  })

  if (me.data && !me.data.isAdmin) return <p className="text-sm text-muted-foreground">Only the admin sees this.</p>
  const parsed = readInvite(value)
  const submit = () => {
    if (!parsed) return
    invite.mutate(parsed)
    setValue("")
  }
  const pending = data.data?.invites.filter((i) => !i.acceptedAt) ?? []

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Invite</CardTitle>
          <CardDescription>An email gets a sign-in link. A GitHub login signs in with GitHub.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <Input placeholder="Email or GitHub login" value={value} onChange={(e) => setValue(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            <Button type="submit" disabled={!parsed}>
              Invite
            </Button>
          </form>
        </CardContent>
      </Card>

      {pending.length > 0 && (
        <section className="flex flex-col gap-2">
          <ListTitle title="Invited" count={pending.length} />
          <div className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
            {pending.map((i) => (
              <div key={i.id} className="flex min-h-14 items-center gap-3 py-2 pr-2 pl-4">
                <Icon icon={i.email ? Mail01Icon : GithubIcon} size={18} className="shrink-0 text-muted-foreground" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{i.email ?? `@${i.github}`}</span>
                  <span className="truncate text-sm text-muted-foreground">Invited {ago(i.createdAt)}</span>
                </span>
                {i.email && (
                  <Button variant="ghost" size="sm" disabled={i.id < 0} onClick={() => resend.mutate(i)}>
                    Resend
                  </Button>
                )}
                <Button variant="ghost" size="sm" disabled={i.id < 0} onClick={() => uninvite.mutate(i.id)}>
                  Cancel
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <ListTitle title="People" count={data.data?.people.length} />
        {!data.data && <Skeleton className="h-16 w-full rounded-xl" />}
        {data.data && (
          <div className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
            {data.data.people.map((p) => {
              const expanded = open === p.userId
              const removable = !p.you && !p.admin && !p.owner
              return (
                <div key={p.userId}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => {
                      setOpen(expanded ? null : p.userId)
                      setConfirm(null)
                    }}
                    className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted active:bg-muted"
                  >
                    <Face name={p.name} image={p.image} className="size-9" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate font-semibold">{p.name}</span>
                        {p.admin && <Badge variant="outline">Admin</Badge>}
                        {p.you && <Badge variant="outline">You</Badge>}
                      </span>
                      <span className="truncate text-sm text-muted-foreground">{personLine(p)}</span>
                    </span>
                    <Icon icon={ArrowDown01Icon} size={18} className={cn("shrink-0 text-muted-foreground transition-transform duration-150 ease-out", expanded && "rotate-180")} />
                  </button>
                  {expanded && (
                    <div className="flex flex-col gap-3 px-4 pt-1 pb-4">
                      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                        <dt className="text-muted-foreground">Email</dt>
                        <dd className="min-w-0 break-all">{p.email}</dd>
                        <dt className="text-muted-foreground">Role</dt>
                        <dd>
                          {p.admin ? "Admin" : "Member"}
                          {p.owner ? " · owner" : ""}
                        </dd>
                        {p.joinedAt > 0 && (
                          <>
                            <dt className="text-muted-foreground">Joined</dt>
                            <dd>{new Date(p.joinedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</dd>
                          </>
                        )}
                        <dt className="text-muted-foreground">Today</dt>
                        <dd className="tabular-nums">{usageLine(p)}</dd>
                        <dt className="text-muted-foreground">Projects</dt>
                        <dd className="min-w-0">
                          {p.projects.length === 0 ? (
                            <span className="text-muted-foreground">None yet</span>
                          ) : (
                            <span className="flex flex-wrap gap-1.5">
                              {p.projects.map((x) => (
                                <Badge key={x.id} variant={x.role === "owner" ? "secondary" : "outline"} render={<Link to={`/projects/${x.id}`} />}>
                                  {x.name}
                                </Badge>
                              ))}
                            </span>
                          )}
                        </dd>
                      </dl>
                      {removable &&
                        (confirm === p.userId ? (
                          <div className="flex flex-col items-start gap-2">
                            <p className="text-sm text-muted-foreground">Signs them out everywhere and revokes their agent keys and apps. Their projects stay, hidden.</p>
                            <span className="flex gap-2">
                              <Button
                                variant="destructive"
                                size="sm"
                                onClick={() => {
                                  setConfirm(null)
                                  setOpen(null)
                                  remove.mutate(p.userId)
                                }}
                              >
                                Remove {p.name}
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => setConfirm(null)}>
                                Keep
                              </Button>
                            </span>
                          </div>
                        ) : (
                          <Button variant="outline" size="sm" className="self-start" onClick={() => setConfirm(p.userId)}>
                            Remove…
                          </Button>
                        ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </>
  )
}

/** Settings → Usage, for the admin: today's calls and model uses on the admin's keys, per person, against their limits. */
export function UsageCard() {
  const me = useMe()
  const data = usePeople()
  if (me.data && !me.data.isAdmin) return <p className="text-sm text-muted-foreground">Only the admin sees this.</p>
  if (!data.data) return <Skeleton className="h-48 w-full rounded-xl" />
  const people = [...data.data.people].sort((a, b) => b.usage.callSeconds - a.usage.callSeconds || b.usage.modelCalls - a.usage.modelCalls)
  const callSeconds = people.reduce((n, p) => n + p.usage.callSeconds, 0)
  const modelCalls = people.reduce((n, p) => n + p.usage.modelCalls, 0)
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Total label="Call minutes today" value={minutes(callSeconds)} />
        <Total label="Model uses today" value={modelCalls} />
      </div>
      <StorageCard />
      <div className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
        {people.map((p) => (
          <div key={p.userId} className="flex items-start gap-3 px-4 py-3">
            <Face name={p.name} image={p.image} className="mt-0.5" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <span className="truncate font-semibold">{p.name}</span>
              <Meter label="Calls" used={minutes(p.usage.callSeconds)} cap={p.usage.callCapMinutes} unit="min" off={!p.usage.callsOn} />
              <Meter label="Model uses" used={p.usage.modelCalls} cap={p.usage.modelCap} />
            </div>
          </div>
        ))}
      </div>
      <p className="px-1 text-sm text-muted-foreground">Calls count from your midnight, model uses from midnight UTC. Limits are per person.</p>
    </>
  )
}

/** Images (#91): storage against the 5 GB cap and this month's uploads. Small and plain; the caps keep R2 free. */
function StorageCard() {
  const s = useStorage().data
  if (!s || s.storedBytes === null || s.monthUploads === null) return null
  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3">
      <Meter label="Image storage" used={s.storedBytes} cap={s.capBytes} format={fmtBytes} />
      <Meter label="Uploads this month" used={s.monthUploads} cap={s.monthCap} />
      {!s.enabled && <span className="text-sm text-muted-foreground">Uploads are off.</span>}
    </div>
  )
}

/** "120 MB", "1.5 GB", "800 KB". */
function fmtBytes(n: number) {
  const MB = 1024 * 1024
  if (n >= 1024 * MB) return `${+(n / 1024 / MB).toFixed(1)} GB`
  if (n >= MB) return `${Math.round(n / MB)} MB`
  return `${Math.round(n / 1024)} KB`
}

function Total({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-xl border bg-card px-4 py-3">
      <span className="font-heading text-2xl font-extrabold tabular-nums">{value}</span>
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
  )
}

/** One quiet bar: how much of today's limit is used. No limit (the admin's model uses) shows only the number. */
function Meter({ label, used, cap, unit, off, format }: { label: string; used: number; cap: number | null; unit?: string; off?: boolean; format?: (n: number) => string }) {
  const share = cap ? Math.min(1, used / cap) : 0
  const u = unit ? ` ${unit}` : ""
  const f = format ?? ((n: number) => n.toLocaleString("en"))
  const value = off ? "Off" : cap === null ? `${f(used)}${u} · no limit` : `${f(used)} of ${f(cap)}${u}`
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums">{value}</span>
      </div>
      {cap !== null && !off && (
        <div className="h-1.5 overflow-hidden rounded-sm bg-muted" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={cap} aria-valuenow={used}>
          <div className={cn("h-full rounded-sm", share >= 1 ? "bg-destructive" : "bg-primary")} style={{ width: `${share * 100}%` }} />
        </div>
      )}
    </div>
  )
}

/** A project's people: the owner shares it by email and takes people off; a member sees who's in and can leave. */
export function ProjectSharing({ p }: { p: Project }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const key = ["project-members", p.id]
  const members = useQuery({ queryKey: key, queryFn: () => api<Member[]>(`/projects/${encodeURIComponent(p.id)}/members`) })
  const [email, setEmail] = useState("")
  const owner = p.role === "owner"

  const share = useMutation({
    mutationFn: (e: string) => api<Member[]>(`/projects/${encodeURIComponent(p.id)}/members`, { method: "POST", json: { email: e } }),
    onMutate: async (e) => {
      await qc.cancelQueries({ queryKey: key })
      const before = qc.getQueryData<Member[]>(key)
      qc.setQueryData<Member[]>(key, (cur) => [...(cur ?? []), { person: `pending:${e}`, role: "member", name: e, email: e, image: null, you: false }])
      return { before }
    },
    onSuccess: (list) => qc.setQueryData(key, list),
    onError: (e, _v, ctx) => {
      qc.setQueryData(key, ctx?.before)
      toast.add({ title: "Not shared", description: e.message, type: "error" })
    },
  })
  const unshare = useMutation({
    mutationFn: (person: string) => api(`/projects/${encodeURIComponent(p.id)}/members/${encodeURIComponent(person)}`, { method: "DELETE" }),
    onMutate: async (person) => {
      await qc.cancelQueries({ queryKey: key })
      const before = qc.getQueryData<Member[]>(key)
      qc.setQueryData<Member[]>(key, (cur) => cur?.filter((m) => m.person !== person))
      return { before }
    },
    onSuccess: (_r, person) => {
      // Leaving: the project is gone from this person's lists.
      if (members.data?.find((m) => m.person === person)?.you) {
        qc.invalidateQueries({ queryKey: ["projects"] })
        qc.invalidateQueries({ queryKey: ["home"] })
        navigate("/projects")
      }
    },
    onError: (e, _v, ctx) => {
      qc.setQueryData(key, ctx?.before)
      toast.add({ title: "Not changed", description: e.message, type: "error" })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  })

  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  return (
    <Card>
      <CardHeader>
        <CardTitle>People</CardTitle>
        <CardDescription>{owner ? "People you share it with see and answer its cards and notes." : `Shared with you by ${p.ownerName ?? "its owner"}.`}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {owner && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!valid) return
              share.mutate(email.trim().toLowerCase())
              setEmail("")
            }}
          >
            <Input type="email" placeholder="Their email" value={email} onChange={(e) => setEmail(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            <Button type="submit" disabled={!valid}>
              Share
            </Button>
          </form>
        )}
        <div className="flex flex-col gap-2">
          {!members.data && <Skeleton className="h-14 w-full rounded-xl" />}
          {members.data?.map((m) => (
            <Item key={m.person} variant="outline" size="sm" className="flex-nowrap">
              <ItemMedia>
                <Face name={m.name} image={m.image} />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle>
                  {m.name}
                  {m.role === "owner" && <Badge variant="outline">Owner</Badge>}
                  {m.you && <Badge variant="outline">You</Badge>}
                </ItemTitle>
                {m.email && <ItemDescription className="truncate">{m.email}</ItemDescription>}
              </ItemContent>
              {m.role === "member" && (owner || m.you) && !m.person.startsWith("pending:") && (
                <ItemActions>
                  <Button variant="ghost" size="sm" onClick={() => unshare.mutate(m.person)}>
                    {m.you ? "Leave" : "Remove"}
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
