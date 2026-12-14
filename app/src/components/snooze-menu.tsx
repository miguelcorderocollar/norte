import { useState } from "react"
import { Clock01Icon } from "@hugeicons/core-free-icons"
import type { Card } from "@shared/model"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { useCardActions } from "@/lib/api"
import { haptic } from "@/lib/haptics"
import { DEFAULT_SNOOZE_MS, snoozeOptions, snoozeQuick, toLocalInput, when } from "@/lib/time"
import { Icon } from "./icons"

/** One snooze, optimistic: the row shows "Later" at once, a failure rolls back with a message. */
export function useSnooze(card: Card) {
  const { defer } = useCardActions()
  return (until: number, label: string) => {
    defer.mutate({ id: card.id, until, from: "list" })
    haptic("snooze")
    toast.add({ title: `Snoozed until ${label}`, description: "Out of sight until then." })
  }
}

export const snoozeDefault = () => {
  const until = Date.now() + DEFAULT_SNOOZE_MS
  return { until, label: when(until) }
}

/** The long-press / right-click menu: Later today, Tomorrow, Next week, Pick a time. */
export function SnoozeMenu({ card, open, onOpenChange }: { card: Card; open: boolean; onOpenChange: (open: boolean) => void }) {
  const snooze = useSnooze(card)
  const [pickOpen, setPickOpen] = useState(false)
  const [pickAt, setPickAt] = useState("")
  const [pickMin, setPickMin] = useState("")
  const go = (until: number, label: string) => {
    onOpenChange(false)
    setPickOpen(false)
    snooze(until, label)
  }
  return (
    <>
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Snooze</DrawerTitle>
            <DrawerDescription className="line-clamp-2">{card.ask}</DrawerDescription>
          </DrawerHeader>
          <div className="flex flex-col gap-1 px-4 pb-4">
            {snoozeOptions().map((o) => (
              <Button key={o.label} variant="ghost" className="h-11 justify-start" onClick={() => go(o.until, o.label)}>
                <Icon icon={Clock01Icon} data-icon="inline-start" />
                {o.label}
              </Button>
            ))}
            <Button
              variant="ghost"
              className="h-11 justify-start"
              onClick={() => {
                setPickMin(toLocalInput(Date.now()))
                setPickAt(toLocalInput(snoozeQuick()[0].until))
                onOpenChange(false)
                setPickOpen(true)
              }}
            >
              <Icon icon={Clock01Icon} data-icon="inline-start" />
              Pick a time
            </Button>
          </div>
        </DrawerContent>
      </Drawer>
      <Dialog open={pickOpen} onOpenChange={setPickOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pick a time</DialogTitle>
            <DialogDescription>The card comes back then.</DialogDescription>
          </DialogHeader>
          <Input type="datetime-local" value={pickAt} min={pickMin} onChange={(e) => setPickAt(e.target.value)} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPickOpen(false)}>
              Cancel
            </Button>
            <Button disabled={!pickAt || pickAt < pickMin} onClick={() => go(new Date(pickAt).getTime(), when(new Date(pickAt).getTime()))}>
              Snooze
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
