import { useEffect } from "react"
import { useNavigate } from "react-router"
import { InboxIcon } from "@hugeicons/core-free-icons"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { toast } from "@/components/ui/toast"
import { useFeedbackActions, useProjects, useThreads } from "@/lib/api"
import { closeMove, setNoteNavigator, useMoveTarget } from "@/lib/quick-feedback"
import { Icon } from "./icons"

/** Pick where a feedback note goes: any open thread, or a project that has none yet (a thread is started for it). One tap moves it. */
export function MoveFeedback() {
  const target = useMoveTarget()
  // The "Filed in…" toast opens the note it is about; it sits outside the router, so it borrows this one's navigate.
  const navigate = useNavigate()
  useEffect(() => {
    setNoteNavigator(navigate)
    return () => setNoteNavigator(null)
  }, [navigate])
  const threads = useThreads()
  const projects = useProjects()
  const { moveItem } = useFeedbackActions()
  const open = (threads.data ?? []).filter((t) => t.status === "open" && !t.isInbox)
  const groups = (projects.data ?? []).map((p) => ({ id: p.id, name: p.name, threads: open.filter((t) => t.projectId === p.id) }))
  const loose = open.filter((t) => !t.projectId)

  const move = (to: { threadId?: number; projectId?: string }, label: string) => {
    if (!target) return
    moveItem.mutate({ itemId: target.itemId, fromThreadId: target.threadId, ...to })
    toast.add({ title: `Moved to ${label}`, type: "success", timeout: 3000 })
    closeMove()
  }
  const row = "flex w-full flex-col items-start rounded-xl px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted active:bg-muted disabled:opacity-50"

  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && closeMove()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move this note</DialogTitle>
          <DialogDescription>Pick a thread. General is for the whole project.</DialogDescription>
        </DialogHeader>
        <div className="-mx-2 flex max-h-[55svh] flex-col gap-3 overflow-y-auto px-2">
          {groups.map((g) => (
            <section key={g.id} className="flex flex-col gap-0.5">
              <h3 className="px-3 text-xs font-medium text-muted-foreground">{g.name}</h3>
              {g.threads.map((t) => (
                <button key={t.id} type="button" className={row} disabled={t.id === target?.threadId} onClick={() => move({ threadId: t.id }, `${g.name} › ${t.title}`)}>
                  <span className="font-medium">{t.title}</span>
                  {t.id === target?.threadId && <span className="text-xs text-muted-foreground">Where it is now</span>}
                </button>
              ))}
              {!g.threads.length && (
                <button type="button" className={row} onClick={() => move({ projectId: g.id }, g.name)}>
                  <span className="font-medium">General in {g.name}</span>
                </button>
              )}
            </section>
          ))}
          {loose.length > 0 && (
            <section className="flex flex-col gap-0.5">
              <h3 className="px-3 text-xs font-medium text-muted-foreground">No project</h3>
              {loose.map((t) => (
                <button key={t.id} type="button" className={row} disabled={t.id === target?.threadId} onClick={() => move({ threadId: t.id }, t.title)}>
                  <span className="font-medium">{t.title}</span>
                </button>
              ))}
            </section>
          )}
          {!groups.length && !loose.length && (
            <p className="flex items-center gap-2 px-3 py-6 text-sm text-muted-foreground">
              <Icon icon={InboxIcon} size={18} />
              No projects or threads yet.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
