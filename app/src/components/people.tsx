import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router"
import { GithubIcon, Mail01Icon } from "@hugeicons/core-free-icons"
import type { Invite, Member, Person, Project } from "@shared/model"
import { Icon } from "@/components/icons"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { api, useMe } from "@/lib/api"
import { ago } from "@/lib/time"

// People (#88): the admin invites and removes people; a project's owner shares it.
// Every change shows at once and rolls back with a message if the server says no.

type PeopleData = { people: Person[]; invites: Invite[] }
const PEOPLE = ["admin-people"]

function Face({ name, image }: { name: string; image: string | null }) {
  return (
    <Avatar className="size-8">
      {image && <AvatarImage src={image} alt="" />}
      <AvatarFallback>{name.trim()[0]?.toUpperCase() ?? "?"}</AvatarFallback>
    </Avatar>
  )
}

/** What the admin typed: an email, or a GitHub login (an @ in front is fine). */
export function readInvite(raw: string): { email: string } | { github: string } | null {
  const v = raw.trim()
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { email: v.toLowerCase() }
  const login = v.replace(/^@/, "")
  if (/^[a-z\d][a-z\d-]{0,38}$/i.test(login)) return { github: login.toLowerCase() }
  return null
}

/** Settings → People, for the admin: who's in, invites, and removing someone. */
export function PeopleCard() {
  const me = useMe()
  const qc = useQueryClient()
  const data = useQuery({ queryKey: PEOPLE, queryFn: () => api<PeopleData>("/admin/people"), enabled: !!me.data?.isAdmin })
  const [value, setValue] = useState("")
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
        <Card>
          <CardHeader>
            <CardTitle>Invited</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {pending.map((i) => (
              <Item key={i.id} variant="outline" size="sm">
                <ItemMedia variant="icon">
                  <Icon icon={i.email ? Mail01Icon : GithubIcon} />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle className="break-all">{i.email ?? `@${i.github}`}</ItemTitle>
                  <ItemDescription>Invited {ago(i.createdAt)}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button variant="ghost" size="sm" disabled={i.id < 0} onClick={() => uninvite.mutate(i.id)}>
                    Cancel
                  </Button>
                </ItemActions>
              </Item>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>People</CardTitle>
          <CardDescription>Removing someone signs them out everywhere and revokes their agent keys and apps. Their projects stay, hidden.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {!data.data && <Skeleton className="h-14 w-full rounded-xl" />}
          {data.data?.people.map((p) => (
            <Item key={p.userId} variant="outline" size="sm" className="flex-nowrap">
              <ItemMedia>
                <Face name={p.name} image={p.image} />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle>
                  {p.name}
                  {p.admin && <Badge variant="outline">Admin</Badge>}
                  {p.you && <Badge variant="outline">You</Badge>}
                </ItemTitle>
                <ItemDescription className="truncate">{p.email}</ItemDescription>
              </ItemContent>
              {!p.you && !p.admin && (
                <ItemActions>
                  {confirm === p.userId ? (
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        setConfirm(null)
                        remove.mutate(p.userId)
                      }}
                    >
                      Remove
                    </Button>
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => setConfirm(p.userId)}>
                      Remove…
                    </Button>
                  )}
                </ItemActions>
              )}
            </Item>
          ))}
        </CardContent>
      </Card>
    </>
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
