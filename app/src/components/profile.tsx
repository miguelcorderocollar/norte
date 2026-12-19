import { useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Link } from "react-router"
import { ArrowRight01Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons"
import type { Profile, Project } from "@shared/model"
import { Icon } from "@/components/icons"
import { ProjectMark } from "@/components/project-icon"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"
import { api, useMe, useProfile, useProjects, type Me } from "@/lib/api"
import { authClient } from "@/lib/auth"
import { ABOUT_PATH, PRIVACY_PATH, rememberSignedIn } from "@/lib/entry"
import { clearNoteOutbox } from "@/lib/note-outbox"
import { clearAllDrafts } from "@/lib/saved-drafts"
import { persister } from "@/lib/offline"
import { cn } from "@/lib/utils"

// Profile (#192): who you are in Norte, for everyone. Your name, how you sign in, your role, your projects.

export function Face({ name, image, className, big }: { name: string; image: string | null; className?: string; big?: boolean }) {
  return (
    <Avatar className={cn("size-8", className)}>
      {image && <AvatarImage src={image} alt="" />}
      <AvatarFallback className={cn(big && "font-heading text-3xl font-extrabold")}>{name.trim()[0]?.toUpperCase() ?? "?"}</AvatarFallback>
    </Avatar>
  )
}

const SIGN_IN: Record<Profile["signIn"][number], string> = { github: "GitHub", email: "Email link" }

/** The row at the top of the phone's Settings list: your face, name and role. It opens your profile. */
export function ProfileRow() {
  const me = useMe()
  const profile = useProfile()
  const user = me.data?.user
  const name = profile.data?.name ?? user?.name ?? user?.email ?? (me.data?.dev ? "Local dev" : "")
  const admin = profile.data?.admin ?? me.data?.isAdmin
  const email = profile.data?.email ?? user?.email
  return (
    <Link
      to="/settings/profile"
      className="flex min-h-18 items-center gap-3 rounded-xl border bg-card px-4 py-3 transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted active:bg-muted"
    >
      <Face name={name || "?"} image={profile.data?.image ?? user?.image ?? null} className="size-11" />
      <span className="flex min-w-0 flex-1 flex-col">
        {name ? <span className="truncate font-semibold">{name}</span> : <Skeleton className="h-5 w-32" />}
        {email && <span className="truncate text-sm text-muted-foreground">{email}</span>}
      </span>
      {admin !== undefined && <Badge variant={admin ? "default" : "secondary"}>{admin ? "Admin" : "Member"}</Badge>}
      <Icon icon={ArrowRight01Icon} size={18} className="shrink-0 text-muted-foreground" />
    </Link>
  )
}

/** Settings → Profile. */
export function ProfileCard() {
  const me = useMe()
  const profile = useProfile()
  const projects = useProjects()
  const p = profile.data
  if (!p) return <Skeleton className="h-96 w-full rounded-xl" />
  const owned = projects.data?.filter((x) => x.role === "owner") ?? []
  const shared = projects.data?.filter((x) => x.role === "member") ?? []
  const since = p.joinedAt ? new Date(p.joinedAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) : null

  return (
    <>
      <section className="flex flex-col items-center gap-3 rounded-xl border bg-card px-4 pt-6 pb-5 text-center">
        <Face name={p.name} image={p.image} className="size-20" big />
        <NameEditor profile={p} canEdit={!!me.data?.user} />
        {p.email && <p className="-mt-2 text-sm break-all text-muted-foreground">{p.email}</p>}
      </section>

      <dl className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
        <Fact label="Role">
          <span className="flex items-center justify-end gap-2">
            {p.owner && <span className="text-muted-foreground">Owner</span>}
            <Badge variant={p.admin ? "default" : "secondary"}>{p.admin ? "Admin" : "Member"}</Badge>
          </span>
        </Fact>
        {p.signIn.length > 0 && <Fact label="Sign-in">{p.signIn.map((m) => (m === "github" && p.githubLogin ? `GitHub (@${p.githubLogin})` : SIGN_IN[m])).join(" · ")}</Fact>}
        {since && <Fact label="Member since">{since}</Fact>}
        {p.admin && (
          <Link
            to="/settings/people"
            className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5 text-sm font-semibold text-brand transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted active:bg-muted"
          >
            People and invites
            <Icon icon={ArrowRight01Icon} size={18} className="shrink-0" />
          </Link>
        )}
      </dl>

      <ProjectList title="Your projects" projects={owned} loading={!projects.data} />
      {shared.length > 0 && <ProjectList title="Shared with you" projects={shared} />}

      <div className="flex items-center gap-4">
        {me.data?.user && <SignOut />}
        <Link to={ABOUT_PATH} className="text-sm font-bold text-brand underline-offset-4 hover:underline">
          About Norte
        </Link>
        <Link to={PRIVACY_PATH} className="text-sm font-bold text-brand underline-offset-4 hover:underline">
          Privacy
        </Link>
      </div>
    </>
  )
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 px-4 py-2.5">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-medium break-words">{children}</dd>
    </div>
  )
}

function ProjectList({ title, projects, loading }: { title: string; projects: Project[]; loading?: boolean }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="px-1 text-sm font-semibold text-muted-foreground">
        {title} {!loading && <span className="tabular-nums">{projects.length}</span>}
      </h3>
      {loading && <Skeleton className="h-14 w-full rounded-xl" />}
      {!loading && projects.length > 0 && (
        <div className="flex flex-col divide-y overflow-hidden rounded-xl border bg-card">
          {projects.map((x) => (
            <Link key={x.id} to={`/projects/${x.id}`} className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted active:bg-muted">
              <ProjectMark name={x.name} icon={x.icon} accent={x.accent} imageUrl={x.iconUrl} size="sm" className="size-8 rounded-lg" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-semibold">{x.name}</span>
                {x.ownerName && <span className="truncate text-sm text-muted-foreground">From {x.ownerName}</span>}
              </span>
              <Icon icon={ArrowRight01Icon} size={18} className="shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}

/** The name, with a pencil to change it. It changes at once; the server's answer replaces it, and a refusal puts it back. */
function NameEditor({ profile, canEdit }: { profile: Profile; canEdit: boolean }) {
  const qc = useQueryClient()
  const [draft, setDraft] = useState<string | null>(null)
  const rename = useMutation({
    mutationFn: (name: string) => api<Profile>("/profile", { method: "PATCH", json: { name } }),
    onMutate: async (name) => {
      await Promise.all([qc.cancelQueries({ queryKey: ["profile"] }), qc.cancelQueries({ queryKey: ["me"] })])
      const before = { profile: qc.getQueryData<Profile>(["profile"]), me: qc.getQueryData<Me>(["me"]) }
      qc.setQueryData<Profile>(["profile"], (p) => p && { ...p, name })
      qc.setQueryData<Me>(["me"], (m) => (m?.user ? { ...m, user: { ...m.user, name } } : m))
      return before
    },
    onSuccess: (p) => qc.setQueryData(["profile"], p),
    onError: (e, _v, before) => {
      qc.setQueryData(["profile"], before?.profile)
      qc.setQueryData(["me"], before?.me)
      toast.add({ title: "Name not changed", description: e.message, type: "error" })
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["me"] })
      qc.invalidateQueries({ queryKey: ["admin-people"] })
    },
  })

  if (draft === null)
    return (
      <div className="flex max-w-full items-center gap-1">
        <h2 className="min-w-0 font-heading text-2xl leading-tight font-extrabold tracking-tight break-words">{profile.name}</h2>
        {canEdit && (
          <Button variant="ghost" size="icon-sm" aria-label="Change your name" onClick={() => setDraft(profile.name)}>
            <Icon icon={PencilEdit02Icon} />
          </Button>
        )}
      </div>
    )

  const name = draft.trim().replace(/\s+/g, " ")
  const valid = name.length > 0 && name.length <= 60
  const done = () => {
    if (valid && name !== profile.name) rename.mutate(name)
    setDraft(null)
  }
  return (
    <form
      className="flex w-full max-w-sm gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        done()
      }}
    >
      <Input
        autoFocus
        aria-label="Your name"
        value={draft}
        maxLength={60}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setDraft(null)
        }}
      />
      <Button type="submit" disabled={!valid}>
        Save
      </Button>
    </form>
  )
}

function SignOut() {
  const qc = useQueryClient()
  return (
    <Button
      variant="outline"
      onClick={async () => {
        try {
          await authClient.signOut()
        } finally {
          // Even if sign-out fails, nothing personal stays on the phone.
          qc.clear()
          persister.removeClient()
          clearNoteOutbox()
          clearAllDrafts()
          rememberSignedIn(false)
        }
        location.href = "/"
      }}
    >
      Sign out
    </Button>
  )
}
