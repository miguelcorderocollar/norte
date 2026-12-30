import { useEffect, useRef, useState } from "react"
import { Link, useLocation, useNavigate, useParams } from "react-router"
import { BubbleChatIcon, LinkSquare02Icon } from "@hugeicons/core-free-icons"
import { PROJECT_ACCENTS, PROJECT_ICONS, type Project, type ProjectStage } from "@shared/model"
import { PageHeader } from "@/components/app-shell"
import { CardRow } from "@/components/card-row"
import { ThreadChips, Updated } from "@/components/count-chip"
import { Icon } from "@/components/icons"
import { ACCENT_CLASS, PROJECT_ICON, ProjectMark } from "@/components/project-icon"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ProjectSharing } from "@/components/people"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Kbd } from "@/components/ui/kbd"
import { Skeleton } from "@/components/ui/skeleton"
import { press, useKeys } from "@/components/desktop/keys"
import { stepTab } from "@/lib/keymap"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toSlug, useAllProjects, useCards, useProject, useRemoveAlias, useRenameProject, useSaveProject, useSaveProjectIcon, useThreads } from "@/lib/api"
import { prepareIcon } from "@/lib/icon-image"
import { toast } from "@/components/ui/toast"
import { agoShort } from "@/lib/time"
import { cn } from "@/lib/utils"

/**
 * A project at a glance: decisions, tasks and open notes as numbers (zeros left out), then "Muted" or "Archived".
 * Nothing to count and nothing to say: no line at all.
 */
export function ProjectStats({ p, className }: { p: Project; className?: string }) {
  const stats = p.archivedAt
    ? []
    : ([
        [p.waiting - p.tasks, "card", "cards"],
        [p.tasks, "task", "tasks"],
        [p.openNotes, "note", "notes"],
      ] as const).filter(([n]) => n > 0)
  // A project shared with you says whose it is (#88).
  const state = p.archivedAt ? "Archived" : p.muted ? "Muted" : p.role === "member" ? (p.ownerName ? `${p.ownerName}'s` : "Shared") : null
  if (!stats.length && !state) return null
  return (
    <span className={cn("flex min-w-0 items-center gap-x-2.5 truncate text-sm text-muted-foreground", className)}>
      {stats.map(([n, one, many]) => (
        <span key={many}>
          <span className="font-semibold text-foreground tabular-nums [[aria-current]_&]:text-inherit">{n}</span> {n === 1 ? one : many}
        </span>
      ))}
      {state && <span>{state}</span>}
    </span>
  )
}

export function ProjectsPage() {
  const all = useAllProjects()
  const isLoading = all.isLoading
  const data = all.data?.filter((p) => !p.archivedAt)
  const archived = all.data?.filter((p) => p.archivedAt) ?? []
  const row = (p: Project) => (
    <Link
      key={p.id}
      to={`/projects/${p.id}`}
      className={cn(
        "flex min-h-16 items-center gap-3 rounded-2xl border bg-card px-3.5 py-2.5 transition-colors outline-none hover:bg-muted/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-muted",
        p.archivedAt && "opacity-70",
      )}
    >
      <ProjectMark name={p.name} icon={p.icon} accent={p.accent} imageUrl={p.iconUrl} size="md" className="rounded-xl" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate font-bold">{p.name}</span>
          <span className="text-xs text-muted-foreground tabular-nums">{agoShort(p.lastActivityAt)}</span>
        </span>
        <ProjectStats p={p} />
      </span>
    </Link>
  )
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Projects" />
      {isLoading ? (
        <Skeleton className="h-20 w-full rounded-2xl" />
      ) : !data?.length ? (
        <Empty className="rounded-3xl border border-dashed">
          <EmptyHeader>
            <EmptyTitle>No projects yet</EmptyTitle>
            <EmptyDescription>They appear when an agent asks something through Norte.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex flex-col gap-2">{data.map(row)}</div>
      )}
      {archived.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-medium text-muted-foreground">Archived</h2>
          {archived.map(row)}
        </div>
      )}
    </div>
  )
}

const STAGES: { value: ProjectStage; label: string; hint: string }[] = [
  { value: "building", label: "Building", hint: "Agents decide anything easy to change later. Cards are for money, secrets, data, taste and hard-to-undo choices." },
  { value: "live", label: "Live", hint: "Real users. Agents ask before user-facing changes, data migrations and anything risky." },
]

const WAITS = [
  { value: "default", label: "Norte's default" },
  { value: "1", label: "1 day" },
  { value: "3", label: "3 days" },
  { value: "7", label: "7 days" },
  { value: "14", label: "14 days" },
  { value: "30", label: "30 days" },
]

const AUTONOMY: { key: "allowMerge" | "allowDeploy" | "allowProdData" | "allowSpend"; label: string; hint: string }[] = [
  { key: "allowMerge", label: "Merge PRs", hint: "Off: agents ask with a card before merging." },
  { key: "allowDeploy", label: "Deploy to production", hint: "Off: agents ask first." },
  { key: "allowProdData", label: "Change production data", hint: "Off: agents ask first." },
  { key: "allowSpend", label: "Spend money", hint: "Off: agents ask first. On: only within the cap." },
]

function ProjectSettings({ p }: { p: Project }) {
  const save = useSaveProject()
  const saveImage = useSaveProjectIcon()
  const fileRef = useRef<HTMLInputElement>(null)
  const upload = async (file: File | undefined) => {
    if (!file) return
    try {
      const blob = await prepareIcon(file)
      saveImage.mutate({ id: p.id, blob, preview: URL.createObjectURL(blob) })
    } catch (e) {
      toast.add({ title: "Image not saved", description: (e as Error).message, type: "error" })
    }
  }
  const rename = useRenameProject()
  const removeAlias = useRemoveAlias()
  const [slug, setSlug] = useState(p.id)
  const saveSlug = () => {
    const next = toSlug(slug)
    if (!next) {
      setSlug(p.id)
      return toast.add({ title: "Slug not changed", description: "A slug needs at least one letter or number.", type: "error" })
    }
    setSlug(next)
    if (next !== p.id) rename.mutate({ id: p.id, slug: next }, { onError: () => setSlug(p.id) })
  }
  const [name, setName] = useState(p.name)
  const [repo, setRepo] = useState(p.repoUrl ?? "")
  const [text, setText] = useState(p.guidelines ?? "")
  const [cap, setCap] = useState(p.spendCapUsd == null ? "" : String(p.spendCapUsd))
  const stage = STAGES.find((s) => s.value === p.stage) ?? STAGES[0]
  return (
    <div className="flex flex-col gap-3">
      <div className="px-1">
        <h2 className="font-heading text-base font-medium">Project settings</h2>
        <p className="text-sm text-muted-foreground">Only for {p.name}.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>About</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="project-name">Name</FieldLabel>
              <Input
                id="project-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => (name.trim() ? name.trim() !== p.name && save.mutate({ id: p.id, name: name.trim() }) : setName(p.name))}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="project-slug">Slug</FieldLabel>
              <FieldDescription>What agents call it. Old slugs keep working.</FieldDescription>
              <Input
                id="project-slug"
                value={slug}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="font-mono"
                onChange={(e) => setSlug(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                onBlur={saveSlug}
              />
            </Field>
            {p.aliases.length > 0 && (
              <Field>
                <FieldLabel>Old slugs</FieldLabel>
                <FieldDescription>Agents using one still reach this project. Remove it to free the slug.</FieldDescription>
                <div className="flex flex-col gap-2">
                  {p.aliases.map((a) => (
                    <Item key={a} variant="outline" size="sm" className="flex-nowrap">
                      <ItemContent className="min-w-0">
                        <ItemTitle className="truncate font-mono">{a}</ItemTitle>
                      </ItemContent>
                      <ItemActions>
                        <Button variant="ghost" size="sm" onClick={() => removeAlias.mutate({ id: p.id, alias: a })}>
                          Remove
                        </Button>
                      </ItemActions>
                    </Item>
                  ))}
                </div>
              </Field>
            )}
            <Field>
              <FieldLabel>Icon</FieldLabel>
              <FieldDescription>Shown on cards and in Cards. Until you pick one, it's the first letter of the name.</FieldDescription>
              <div className="flex items-center gap-3">
                <ProjectMark name={p.name} icon={p.icon} accent={p.accent} imageUrl={p.iconUrl} size="md" className="rounded-xl" />
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/webp,image/jpeg,image/svg+xml"
                  className="hidden"
                  onChange={(e) => {
                    void upload(e.target.files?.[0])
                    e.target.value = ""
                  }}
                />
                <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                  Upload image
                </Button>
                {p.iconUrl && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => saveImage.mutate({ id: p.id, blob: null, preview: null })}>
                    Remove image
                  </Button>
                )}
              </div>
              <ToggleGroup
                spacing={1}
                className="flex-wrap"
                value={p.icon ? [p.icon] : []}
                onValueChange={(v) => save.mutate({ id: p.id, icon: (v[0] as Project["icon"]) ?? null })}
              >
                {PROJECT_ICONS.map((i) => (
                  <ToggleGroupItem key={i} value={i} aria-label={i} className="size-10 rounded-xl">
                    <Icon icon={PROJECT_ICON[i]} size={20} />
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <div className="flex flex-wrap items-center gap-2 pt-1" role="group" aria-label="Accent">
                {PROJECT_ACCENTS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-label={`Accent ${a}`}
                    aria-pressed={p.accent === a}
                    onClick={() => save.mutate({ id: p.id, accent: p.accent === a ? null : a })}
                    className={`flex size-10 items-center justify-center rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 ${ACCENT_CLASS[a]} ${p.accent === a ? "ring-2 ring-foreground" : ""}`}
                  >
                    <Icon icon={p.icon ? PROJECT_ICON[p.icon] : PROJECT_ICON.folder} size={18} />
                  </button>
                ))}
              </div>
            </Field>
            <Field>
              <FieldLabel htmlFor="project-repo">Repository</FieldLabel>
              <Input
                id="project-repo"
                type="url"
                inputMode="url"
                placeholder="https://github.com/…"
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                onBlur={() => repo.trim() !== (p.repoUrl ?? "") && save.mutate({ id: p.id, repoUrl: repo.trim() || null })}
              />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>How agents work here</CardTitle>
          <CardDescription>Agents see this when they check in, and again whenever it changes.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel>Stage</FieldLabel>
              <FieldDescription>{stage.hint}</FieldDescription>
              <Select items={STAGES} value={p.stage} onValueChange={(v) => save.mutate({ id: p.id, stage: v as ProjectStage })}>
                <SelectTrigger className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {STAGES.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>Agents may</FieldLabel>
              <FieldDescription>Turned off means the agent asks with a card first.</FieldDescription>
              <div className="flex flex-col gap-3 pt-1">
                {AUTONOMY.map((a) => (
                  <Field key={a.key} orientation="horizontal">
                    <FieldContent>
                      <FieldLabel htmlFor={a.key}>{a.label}</FieldLabel>
                      <FieldDescription>{a.hint}</FieldDescription>
                    </FieldContent>
                    <Switch id={a.key} checked={p[a.key]} onCheckedChange={(v) => save.mutate({ id: p.id, [a.key]: v })} />
                  </Field>
                ))}
              </div>
              {p.allowSpend && (
                <div className="flex items-center gap-2 pt-1">
                  <FieldLabel htmlFor="spend-cap" className="shrink-0">Monthly cap ($)</FieldLabel>
                  <Input
                    id="spend-cap"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    className="w-28"
                    placeholder="none"
                    value={cap}
                    onChange={(e) => setCap(e.target.value)}
                    onBlur={() => {
                      const n = cap.trim() === "" ? null : Number(cap)
                      if (n !== null && !(n >= 0)) return setCap(p.spendCapUsd == null ? "" : String(p.spendCapUsd))
                      if (n !== p.spendCapUsd) save.mutate({ id: p.id, spendCapUsd: n })
                    }}
                  />
                </div>
              )}
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="apply-defaults">Go ahead if I don't answer</FieldLabel>
                <FieldDescription>Off: cards wait until you answer.</FieldDescription>
              </FieldContent>
              <Switch id="apply-defaults" checked={p.applyDefaults} onCheckedChange={(v) => save.mutate({ id: p.id, applyDefaults: v })} />
            </Field>
            {p.applyDefaults && (
              <Field>
                <FieldLabel>Wait</FieldLabel>
                <Select
                  items={WAITS}
                  value={p.defaultWaitDays == null ? "default" : String(p.defaultWaitDays)}
                  onValueChange={(v) => save.mutate({ id: p.id, defaultWaitDays: v === "default" ? null : Number(v) })}
                >
                  <SelectTrigger className="w-48" aria-label="Wait">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {WAITS.map((w) => (
                        <SelectItem key={w.value} value={w.value}>
                          {w.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="guidelines">Guidelines</FieldLabel>
              <FieldDescription>Optional, Markdown. How free agents are to decide, what is a card and what isn't.</FieldDescription>
              <Textarea
                id="guidelines"
                rows={7}
                value={text}
                placeholder="Small, reversible things: just decide. Cards are for money, secrets and deleting data."
                onChange={(e) => setText(e.target.value)}
                onBlur={() => text.trim() !== (p.guidelines ?? "").trim() && save.mutate({ id: p.id, guidelines: text.trim() || null })}
              />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Notifications</CardTitle>
        </CardHeader>
        <CardContent>
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="interrupt">Interrupt me</FieldLabel>
              <FieldDescription>When an agent says work is stopped here, notify me right away (outside quiet hours).</FieldDescription>
            </FieldContent>
            <Switch id="interrupt" checked={p.interrupt} onCheckedChange={(v) => save.mutate({ id: p.id, interrupt: v })} />
          </Field>
          <Field orientation="horizontal" className="mt-4">
            <FieldContent>
              <FieldLabel htmlFor="muted">Mute project</FieldLabel>
              <FieldDescription>Cards still arrive and count, but no pushes, and it's left off Home. For paused projects.</FieldDescription>
            </FieldContent>
            <Switch id="muted" checked={p.muted} onCheckedChange={(v) => save.mutate({ id: p.id, muted: v })} />
          </Field>
          <Field orientation="horizontal" className="mt-4">
            <FieldContent>
              <FieldLabel htmlFor="in-calls">In voice calls</FieldLabel>
              <FieldDescription>Off: calls leave this project's cards out of the greeting and the list.</FieldDescription>
            </FieldContent>
            <Switch id="in-calls" checked={p.inCalls} onCheckedChange={(v) => save.mutate({ id: p.id, inCalls: v })} />
          </Field>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Archive</CardTitle>
          <CardDescription>
            {p.archivedAt
              ? "Archived: hidden from lists, and agents can't add cards. Restore it any time."
              : "Hides the project from lists and stops new cards (agents are told it's archived). You can restore it."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => save.mutate({ id: p.id, archived: !p.archivedAt })}>
            {p.archivedAt ? "Restore project" : "Archive project"}
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}

const PROJECT_TABS = ["waiting", "decided", "feedback", "settings"] as const
type ProjectTab = (typeof PROJECT_TABS)[number]

/** `id`: the desktop layout shows the project beside the list and says which one; the phone reads it from the address. */
export function ProjectPage({ id: idProp }: { id?: string } = {}) {
  const fromRoute = useParams().id
  const id = idProp ?? fromRoute!
  const project = useProject(id)
  const waiting = useCards({ project: id, status: ["waiting"], order: "focus", deferred: true })
  const decided = useCards({ project: id, status: ["answered", "picked_up", "declined", "defaulted"], order: "recent" })
  const threads = useThreads(id)
  const p = project.data
  const location = useLocation()
  const navigate = useNavigate()
  // After a rename the page comes back on Settings, where the rename was made.
  const [tab, setTab] = useState<ProjectTab>(() => ((location.state as { tab?: ProjectTab } | null)?.tab === "settings" ? "settings" : "waiting"))
  // An old slug in the address (#255): the server answers with the renamed project, so move to its address.
  useEffect(() => {
    if (p && p.id !== id) navigate(`/projects/${p.id}${location.search}`, { replace: true, state: location.state })
  }, [p, id, navigate, location.search, location.state])
  // Enter answers the project's cards; [ and ] step through its tabs.
  useKeys({ Enter: () => press("answer"), "[": () => setTab((t) => stepTab(PROJECT_TABS, t, -1)), "]": () => setTab((t) => stepTab(PROJECT_TABS, t, 1)) })

  if (project.isLoading || !p) return <Skeleton className="h-40 w-full rounded-3xl" />

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        back={{ to: "/projects", label: "Projects", desktop: false }}
        title={p.name}
        action={
          p.waiting > 0 ? (
            <Button nativeButton={false} data-kbd="answer" render={<Link to={`/focus?project=${p.id}`} />}>
              Answer
              <Kbd className="hidden bg-primary-foreground/15 text-primary-foreground lg:inline-flex">↵</Kbd>
            </Button>
          ) : undefined
        }
      >
        {p.repoUrl && (
          <Button variant="outline" size="sm" className="mt-1 self-start" nativeButton={false} render={<a href={p.repoUrl} target="_blank" rel="noreferrer" />}>
            <Icon icon={LinkSquare02Icon} data-icon="inline-start" />
            Repository
          </Button>
        )}
      </PageHeader>

      <Tabs value={tab} onValueChange={(v) => setTab(v as ProjectTab)}>
        <TabsList className="w-full">
          <TabsTrigger value="waiting">Waiting</TabsTrigger>
          <TabsTrigger value="decided">Decisions</TabsTrigger>
          <TabsTrigger value="feedback">Notes</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>
        <TabsContent value="waiting" className="flex flex-col gap-2 pt-3">
          {waiting.data?.length ? waiting.data.map((c) => <CardRow key={c.id} card={c} hideProject />) : <p className="py-6 text-center text-sm text-muted-foreground">Nothing waiting here.</p>}
        </TabsContent>
        <TabsContent value="decided" className="flex flex-col gap-2 pt-3">
          <p className="text-sm text-muted-foreground">What you've decided. Agents read this with the `decisions` tool before asking.</p>
          {decided.data?.length ? decided.data.map((c) => <CardRow key={c.id} card={c} hideProject />) : <p className="py-6 text-center text-sm text-muted-foreground">No decisions yet.</p>}
        </TabsContent>
        <TabsContent value="feedback" className="flex flex-col gap-2 pt-3">
          {threads.data?.length ? (
            threads.data.map((t) => (
              <Item key={t.id} variant="outline" className="rounded-2xl bg-card" render={<Link to={`/notes/${t.id}`} />}>
                <ItemMedia variant="icon">
                  <Icon icon={BubbleChatIcon} />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>{t.title}</ItemTitle>
                  <span className="flex items-center justify-between gap-2">
                    <ThreadChips thread={t} />
                    <Updated at={t.updatedAt} />
                  </span>
                </ItemContent>
              </Item>
            ))
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">No notes threads for this project.</p>
          )}
        </TabsContent>
        <TabsContent value="settings" className="flex flex-col gap-3 pt-3">
          <ProjectSharing p={p} />
          {/* Settings are the owner's (#88); a member sees who's in and can leave. */}
          {p.role === "owner" && <ProjectSettings key={p.id} p={p} />}
        </TabsContent>
      </Tabs>
    </div>
  )
}
