import { useSearchParams } from "react-router"
import { Search01Icon } from "@hugeicons/core-free-icons"
import { EFFORTS, KINDS, PRIORITIES } from "@shared/model"
import { PageHeader } from "@/components/app-shell"
import { CardRow } from "@/components/card-row"
import { Icon, KIND_ICON } from "@/components/icons"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useCards, useProjects } from "@/lib/api"

const STATUS_TABS = {
  waiting: { label: "Waiting", status: ["waiting", "needs_info"] },
  answered: { label: "Answered", status: ["answered"] },
  done: { label: "Done", status: ["picked_up", "declined", "defaulted", "withdrawn"] },
  all: { label: "All", status: [] as string[] },
} as const
type Tab = keyof typeof STATUS_TABS

/** Everything, with filters: when you want to choose for yourself rather than take a door. */
export function BrowsePage() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get("tab") as Tab) || "waiting"
  const project = params.get("project") ?? ""
  const kinds = params.get("kind")?.split(",").filter(Boolean) ?? []
  const efforts = params.get("effort")?.split(",").filter(Boolean) ?? []
  const priorities = params.get("priority")?.split(",").filter(Boolean) ?? []
  const q = params.get("q") ?? ""

  const set = (key: string, value: string | string[] | null) => {
    const next = new URLSearchParams(params)
    const v = Array.isArray(value) ? value.join(",") : value
    if (v) next.set(key, v)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const projects = useProjects()
  const cards = useCards({
    status: [...STATUS_TABS[tab].status],
    project: project || undefined,
    kind: kinds,
    effort: efforts,
    priority: priorities,
    q: q || undefined,
    deferred: true,
    order: tab === "waiting" ? "focus" : "recent",
  })

  const projectItems = [{ value: "", label: "All projects" }, ...(projects.data ?? []).map((p) => ({ value: p.id, label: p.name }))]

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Browse" description="Everything, your way." />

      <Tabs value={tab} onValueChange={(v) => set("tab", v === "waiting" ? null : String(v))}>
        <TabsList className="w-full">
          {Object.entries(STATUS_TABS).map(([k, t]) => (
            <TabsTrigger key={k} value={k}>
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="flex flex-col gap-3">
        <div className="flex gap-2">
          <InputGroup className="flex-1">
            <InputGroupInput placeholder="Search" defaultValue={q} onChange={(e) => set("q", e.target.value || null)} />
            <InputGroupAddon>
              <Icon icon={Search01Icon} />
            </InputGroupAddon>
          </InputGroup>
          <Select items={projectItems} value={project} onValueChange={(v) => set("project", (v as string) || null)}>
            <SelectTrigger className="w-40 shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {projectItems.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <div className="-mx-4 overflow-x-auto px-4 pb-1">
          <ToggleGroup multiple variant="outline" size="sm" value={kinds} onValueChange={(v) => set("kind", v as string[])}>
            {KINDS.map((k) => (
              <ToggleGroupItem key={k.id} value={k.id} className="rounded-full">
                <Icon icon={KIND_ICON[k.id]} data-icon="inline-start" />
                {k.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <ToggleGroup multiple variant="outline" size="sm" value={priorities} onValueChange={(v) => set("priority", v as string[])}>
          {PRIORITIES.map((p) => (
            <ToggleGroupItem key={p.id} value={p.id} className="rounded-full">
              {p.label} priority
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <ToggleGroup multiple variant="outline" size="sm" value={efforts} onValueChange={(v) => set("effort", v as string[])}>
          {EFFORTS.map((e) => (
            <ToggleGroupItem key={e.id} value={e.id} className="rounded-full">
              {e.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {cards.isLoading ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 w-full rounded-2xl" />
          ))}
        </div>
      ) : cards.data?.length ? (
        <div className="flex flex-col gap-2">
          {cards.data.map((c) => (
            <CardRow key={c.id} card={c} />
          ))}
        </div>
      ) : (
        <Empty className="rounded-3xl border border-dashed">
          <EmptyHeader>
            <EmptyTitle>Nothing matches</EmptyTitle>
            <EmptyDescription>Try fewer filters.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  )
}
