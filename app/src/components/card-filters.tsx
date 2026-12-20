import { EFFORTS, KINDS, PRIORITIES } from "@shared/model"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { rememberGroup, rememberedGroup, resolveGroup, type Group } from "@/lib/card-groups"

export type { Group }

/** The Cards filters as the address holds them. The phone sheet and the desktop popover edit the same ones. */
export type CardFilterState = {
  project: string
  priorities: string[]
  kinds: string[]
  efforts: string[]
  group: Group
}

export function readCardFilters(params: URLSearchParams): CardFilterState {
  const list = (key: string) => params.get(key)?.split(",").filter(Boolean) ?? []
  return {
    project: params.get("project") ?? "",
    priorities: list("priority"),
    kinds: list("kind"),
    efforts: list("effort"),
    group: resolveGroup(params.get("group"), params.get("tab") || "waiting", rememberedGroup()),
  }
}

/** How many filters narrow the list. Grouping isn't one: it hides nothing. */
export const filterCount = (f: CardFilterState, withProject = true) => (withProject && f.project ? 1 : 0) + f.priorities.length + f.kinds.length + f.efforts.length

/** How many filters are on, as a filled badge on the Filters button: easy to see from the list (#186). */
export function FilterCount({ n }: { n: number }) {
  return <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-xs leading-none font-bold text-primary-foreground tabular-nums">{n}</span>
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

/**
 * Project, priority, kind, effort and grouping. Every tap applies at once (the list behind changes as you go).
 * `projects`: leave out where the project is chosen elsewhere (the desktop sidebar).
 */
export function CardFilterFields({
  value,
  set,
  projects,
}: {
  value: CardFilterState
  set: (key: string, value: string | string[] | null) => void
  projects?: { id: string; name: string }[]
}) {
  return (
    <>
      {projects && projects.length > 1 && (
        <Field label="Project">
          <ToggleGroup variant="outline" size="sm" className="flex-wrap" value={value.project ? [value.project] : []} onValueChange={(v) => set("project", (v[0] as string) ?? null)}>
            {projects.map((p) => (
              <ToggleGroupItem key={p.id} value={p.id}>
                {p.name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
      )}
      <Field label="Priority">
        <ToggleGroup multiple variant="outline" size="sm" value={value.priorities} onValueChange={(v) => set("priority", v as string[])}>
          {PRIORITIES.map((p) => (
            <ToggleGroupItem key={p.id} value={p.id}>
              {p.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <Field label="Kind">
        <ToggleGroup multiple variant="outline" size="sm" className="flex-wrap" value={value.kinds} onValueChange={(v) => set("kind", v as string[])}>
          {KINDS.map((k) => (
            <ToggleGroupItem key={k.id} value={k.id}>
              {k.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <Field label="Effort">
        <ToggleGroup multiple variant="outline" size="sm" className="flex-wrap" value={value.efforts} onValueChange={(v) => set("effort", v as string[])}>
          {EFFORTS.map((e) => (
            <ToggleGroupItem key={e.id} value={e.id}>
              {e.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <Field label="Group by">
        <ToggleGroup variant="outline" size="sm" value={[value.group]} onValueChange={(v) => {
            const next = v[0] as Group | undefined
            if (!next) return
            // Remembered on this device, and written to the address so the list (and a shared link) follows it.
            rememberGroup(next)
            set("group", next)
          }}
        >
          <ToggleGroupItem value="project">Project</ToggleGroupItem>
          <ToggleGroupItem value="priority">Priority</ToggleGroupItem>
        </ToggleGroup>
      </Field>
    </>
  )
}
