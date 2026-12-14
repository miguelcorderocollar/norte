import { DialogContent } from "@/components/ui/dialog"
import { useKeyboardInset } from "@/lib/use-keyboard-inset"
import { cn } from "@/lib/utils"

/**
 * A dialog you type in. Below the desktop width it is a sheet on the bottom edge of what you can see, so the
 * on-screen keyboard never covers it: it sits on top of the keyboard and scrolls inside if it is taller than
 * the space left (the quick note sheet does the same, #146). From 1024px it is the usual centred dialog.
 */
export function KeyboardDialogContent({ open, className, style, ...props }: React.ComponentProps<typeof DialogContent> & { open: boolean }) {
  const kb = useKeyboardInset(open)
  return (
    <DialogContent
      className={cn(
        "max-lg:top-auto max-lg:bottom-(--kb) max-lg:max-h-(--vvh) max-lg:translate-y-0 max-lg:overflow-y-auto max-lg:rounded-b-none max-lg:pb-[max(1.5rem,env(safe-area-inset-bottom))] max-sm:max-w-full",
        "max-lg:duration-250 max-lg:ease-drawer max-lg:data-closed:duration-200 max-lg:data-open:slide-in-from-bottom-full max-lg:data-closed:slide-out-to-bottom-full max-lg:data-open:zoom-in-100 max-lg:data-closed:zoom-out-100",
        className,
      )}
      style={{ ...style, ...({ "--kb": `${kb.inset}px`, "--vvh": kb.height ? `${kb.height}px` : "100dvh" } as React.CSSProperties) }}
      {...props}
    />
  )
}
