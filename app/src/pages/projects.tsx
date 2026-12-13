import { Link, useParams } from "react-router"
import { ArrowLeft01Icon, ArrowRight01Icon, BubbleChatIcon, Folder01Icon, LinkSquare02Icon } from "@hugeicons/core-free-icons"
import { softCount } from "@shared/model"
import { PageHeader } from "@/components/app-shell"
import { CardRow } from "@/components/card-row"
import { Icon } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Item, ItemActions, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useCards, useProject, useProjects, useSaveProject, useSettings, useThreads } from "@/lib/api"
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
                <Icon icon={Folder01Icon} />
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

const BUDGETS = [3, 5, 8, 12, 20]

export function ProjectPage() {
  const id = useParams().id!
  const project = useProject(id)
  const settings = useSettings()
  const save = useSaveProject()
  const waiting = useCards({ project: id, status: ["waiting"], order: "focus", deferred: true })
  const decided = useCards({ project: id, status: ["answered", "picked_up", "declined", "defaulted"], order: "recent" })
  const threads = useThreads(id)
  const p = project.data

  if (project.isLoading || !p) return <Skeleton className="h-40 w-full rounded-3xl" />

  const globalBudget = settings.data?.projectBudget ?? 0
  const budgetItems = [
    { value: "default", label: `Default (${globalBudget > 0 ? globalBudget : "no limit"})` },
    { value: "0", label: "No limit" },
    ...BUDGETS.map((b) => ({ value: String(b), label: String(b) })),
  ]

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
          <Card>
            <CardHeader>
              <CardTitle>How {p.name} reaches you</CardTitle>
              <CardDescription>Only for this project.</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldLabel htmlFor="interrupt">Interrupt me</FieldLabel>
                    <FieldDescription>When an agent says work is stopped here, notify me right away (outside quiet hours).</FieldDescription>
                  </FieldContent>
                  <Switch id="interrupt" checked={p.interrupt} onCheckedChange={(v) => save.mutate({ id: p.id, interrupt: v })} />
                </Field>
                <Field>
                  <FieldLabel>Open cards allowed</FieldLabel>
                  <FieldDescription>Optional. Past this, agents are told to decide for themselves using their default.</FieldDescription>
                  <Select
                    items={budgetItems}
                    value={p.budget == null ? "default" : String(p.budget)}
                    onValueChange={(v) => save.mutate({ id: p.id, budget: v === "default" ? null : Number(v) })}
                  >
                    <SelectTrigger className="w-48">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {budgetItems.map((b) => (
                          <SelectItem key={b.value} value={b.value}>
                            {b.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </FieldGroup>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
