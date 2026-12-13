import { useState } from "react"
import { Link, useParams } from "react-router"
import { ArrowLeft01Icon, ArrowRight01Icon, BubbleChatIcon, LinkSquare02Icon } from "@hugeicons/core-free-icons"
import { PROJECT_ACCENTS, PROJECT_ICONS, softCount, type Project, type ProjectStage } from "@shared/model"
import { PageHeader } from "@/components/app-shell"
import { CardRow } from "@/components/card-row"
import { Icon } from "@/components/icons"
import { ACCENT_CLASS, PROJECT_ICON, ProjectMark } from "@/components/project-icon"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useCards, useProject, useProjects, useSaveProject, useThreads } from "@/lib/api"
import { ago } from "@/lib/time"

export function ProjectsPage() {
  const { data, isLoading } = useProjects()
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Projects" description="Created automatically when an agent first asks about one." />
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
        <div className="flex flex-col gap-2">
          {data.map((p) => (
            <Item key={p.id} variant="outline" className="rounded-2xl bg-card" render={<Link to={`/projects/${p.id}`} />}>
              <ItemMedia variant="icon">
                <ProjectMark name={p.name} icon={p.icon} accent={p.accent} />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{p.name}</ItemTitle>
                <ItemDescription>
                  {softCount(p.waiting)} · active {ago(p.lastActivityAt)}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Icon icon={ArrowRight01Icon} size={16} className="text-muted-foreground" />
              </ItemActions>
            </Item>
          ))}
        </div>
      )}
    </div>
  )
}

const STAGES: { value: ProjectStage; label: string; hint: string }[] = [
  { value: "building", label: "Building", hint: "Agents decide anything easy to change later. Cards are for money, secrets, data, taste and hard-to-undo choices." },
  { value: "live", label: "Live", hint: "Real users. Agents ask before user-facing changes, data migrations and anything risky." },
]

function ProjectSettings({ p }: { p: Project }) {
  const save = useSaveProject()
  const [name, setName] = useState(p.name)
  const [repo, setRepo] = useState(p.repoUrl ?? "")
  const [text, setText] = useState(p.guidelines ?? "")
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
              <FieldLabel>Icon</FieldLabel>
              <FieldDescription>Shown on cards and in Browse. Until you pick one, it's the first letter of the name.</FieldDescription>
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
        </CardContent>
      </Card>
    </div>
  )
}

export function ProjectPage() {
  const id = useParams().id!
  const project = useProject(id)
  const waiting = useCards({ project: id, status: ["waiting"], order: "focus", deferred: true })
  const decided = useCards({ project: id, status: ["answered", "picked_up", "declined", "defaulted"], order: "recent" })
  const threads = useThreads(id)
  const p = project.data

  if (project.isLoading || !p) return <Skeleton className="h-40 w-full rounded-3xl" />

  return (
    <div className="flex flex-col gap-6">
      <Button variant="ghost" size="sm" className="-ml-2 self-start" nativeButton={false} render={<Link to="/projects" />}>
        <Icon icon={ArrowLeft01Icon} data-icon="inline-start" />
        Projects
      </Button>
      <PageHeader
        title={p.name}
        description={p.description ?? undefined}
        action={
          p.waiting > 0 ? (
            <Button nativeButton={false} render={<Link to={`/focus?project=${p.id}`} />}>
              Answer
            </Button>
          ) : undefined
        }
      />
      {p.repoUrl && (
        <Button variant="outline" size="sm" className="-mt-3 self-start" nativeButton={false} render={<a href={p.repoUrl} target="_blank" rel="noreferrer" />}>
          <Icon icon={LinkSquare02Icon} data-icon="inline-start" />
          Repository
        </Button>
      )}

      <Tabs defaultValue="waiting">
        <TabsList className="w-full">
          <TabsTrigger value="waiting">Waiting</TabsTrigger>
          <TabsTrigger value="decided">Decisions</TabsTrigger>
          <TabsTrigger value="feedback">Feedback</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
        </TabsList>
        <TabsContent value="waiting" className="flex flex-col gap-2 pt-3">
          {waiting.data?.length ? waiting.data.map((c) => <CardRow key={c.id} card={c} />) : <p className="py-6 text-center text-sm text-muted-foreground">Nothing waiting here.</p>}
        </TabsContent>
        <TabsContent value="decided" className="flex flex-col gap-2 pt-3">
          <p className="text-sm text-muted-foreground">What you've decided. Agents read this with the `decisions` tool before asking.</p>
          {decided.data?.length ? decided.data.map((c) => <CardRow key={c.id} card={c} />) : <p className="py-6 text-center text-sm text-muted-foreground">No decisions yet.</p>}
        </TabsContent>
        <TabsContent value="feedback" className="flex flex-col gap-2 pt-3">
          {threads.data?.length ? (
            threads.data.map((t) => (
              <Item key={t.id} variant="outline" className="rounded-2xl bg-card" render={<Link to={`/feedback/${t.id}`} />}>
                <ItemMedia variant="icon">
                  <Icon icon={BubbleChatIcon} />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>{t.title}</ItemTitle>
                  <ItemDescription>{t.itemCount} items</ItemDescription>
                </ItemContent>
              </Item>
            ))
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">No feedback threads for this project.</p>
          )}
        </TabsContent>
        <TabsContent value="settings" className="pt-3">
          <ProjectSettings key={p.id} p={p} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
