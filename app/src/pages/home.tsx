import { Link } from "react-router"
import { ArrowRight01Icon, BubbleChatIcon, Call02Icon, FlashIcon, Robot01Icon, ShuffleIcon } from "@hugeicons/core-free-icons"
import { kindLabel, KINDS, softCount } from "@shared/model"
import { Compass, Icon, KIND_ICON } from "@/components/icons"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { useHome, useMe } from "@/lib/api"
import { ago, greeting } from "@/lib/time"
import { cn } from "@/lib/utils"

function Door({ to, title, hint, icon, tone }: { to: string; title: string; hint: string; icon: React.ComponentProps<typeof Icon>["icon"]; tone?: "brand" }) {
  return (
    <Link
      to={to}
      className={cn(
        "group flex items-center gap-4 rounded-3xl border bg-card p-4 transition-all hover:-translate-y-0.5 hover:shadow-sm active:translate-y-0",
        tone === "brand" && "border-brand/30 bg-brand-soft",
      )}
    >
      <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-2xl bg-muted", tone === "brand" && "bg-brand text-brand-foreground")}>
        <Icon icon={icon} size={22} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-[17px] font-semibold">{title}</span>
        <span className="text-sm text-muted-foreground">{hint}</span>
      </span>
      <Icon icon={ArrowRight01Icon} size={18} className="ml-auto text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  )
}

export function HomePage() {
  const { data, isLoading } = useHome()
  const me = useMe()

  if (isLoading || !data) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-10 w-48" />
        <Skeleton className="h-20 w-full rounded-3xl" />
        <Skeleton className="h-20 w-full rounded-3xl" />
        <Skeleton className="h-20 w-full rounded-3xl" />
      </div>
    )
  }

  const status =
    data.waiting === 0
      ? "Nothing needs you right now."
      : data.blocking > 0
        ? `${softCount(data.waiting).replace(/^./, (c) => c.toUpperCase())}. ${data.blocking === 1 ? "One is" : "A few are"} holding work up.`
        : `${softCount(data.waiting).replace(/^./, (c) => c.toUpperCase())}. Nothing urgent.`

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-2 md:hidden">
          <Compass className="size-6" />
          <span className="font-semibold tracking-tight">Norte</span>
        </div>
        <h1 className="text-3xl font-semibold tracking-tight">{greeting()}</h1>
        <p className="text-muted-foreground">{status}</p>
      </header>

      {data.waiting > 0 && me.data?.voiceCalls && <Door to="/call" title="Talk it through" hint="A hands-free call: Norte reads, you answer" icon={Call02Icon} />}

      {data.waiting === 0 ? (
        <Empty className="rounded-3xl border border-dashed">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Compass className="size-6" />
            </EmptyMedia>
            <EmptyTitle>All clear</EmptyTitle>
            <EmptyDescription>Agents will bring things here when they need you. Go do something nice.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" nativeButton={false} render={<Link to="/browse?status=answered,picked_up,declined,defaulted" />}>
              See past answers
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold tracking-tight">What do you feel like?</h2>
          <div className="flex flex-col gap-3">
            {data.blocking > 0 && <Door to="/focus?blocking=1" title="Unblock something" hint="Work is stopped until you answer" icon={FlashIcon} tone="brand" />}
            {data.quick > 0 && <Door to="/focus?effort=tap" title="Something quick" hint={`Taps, seconds each · ${softCount(data.quick)}`} icon={FlashIcon} />}
            {data.projects.slice(0, 3).map((p) => (
              <Door key={p.id} to={`/focus?project=${p.id}`} title={p.name} hint={`${softCount(p.waiting)} · active ${ago(p.lastActivityAt)}`} icon={KIND_ICON.direction} />
            ))}
            <Door to="/focus?order=random" title="Surprise me" hint="One card, any kind" icon={ShuffleIcon} />
          </div>

          {data.kinds.length > 0 && (
            <div className="mt-2 flex flex-col gap-2">
              <h3 className="text-sm text-muted-foreground">Or by the kind of thinking</h3>
              <div className="flex flex-wrap gap-2">
                {KINDS.filter((k) => data.kinds.some((x) => x.kind === k.id)).map((k) => (
                  <Button key={k.id} variant="outline" className="rounded-full" nativeButton={false} render={<Link to={`/focus?kind=${k.id}`} />}>
                    <Icon icon={KIND_ICON[k.id]} data-icon="inline-start" />
                    {kindLabel(k.id)}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {data.feedbackUnseenByMe > 0 && <Door to="/feedback" title="Agents replied to your feedback" hint="New replies and status changes" icon={BubbleChatIcon} />}

      {data.recentlyPickedUp.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium text-muted-foreground">Recently acted on</h2>
          <ul className="flex flex-col gap-2">
            {data.recentlyPickedUp.map((r) => (
              <li key={r.id}>
                <Link to={`/cards/${r.id}`} className="flex items-start gap-3 rounded-2xl px-1 py-1.5 hover:bg-muted/50">
                  <Icon icon={Robot01Icon} size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
                  <span className="flex min-w-0 flex-col text-sm">
                    <span className="truncate">{r.ask}</span>
                    <span className="truncate text-muted-foreground">
                      {r.projectName} · {r.pickupNote ?? "picked up"} · {ago(r.at)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Button variant="link" className="self-start px-0" nativeButton={false} render={<Link to="/browse" />}>
        See everything
        <Icon icon={ArrowRight01Icon} data-icon="inline-end" />
      </Button>
    </div>
  )
}
