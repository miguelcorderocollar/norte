import { useState } from "react"
import { useLocation, useNavigate } from "react-router"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { TypedNoteDialog } from "@/components/quick-feedback"
import { useQuickFeedback } from "@/lib/quick-feedback"
import { dropShare, readShare } from "@/lib/share"
import { HomePage } from "./home"

/**
 * Where the phone's share sheet lands (`share_target` in the manifest). The typed quick-note sheet opens
 * with what was shared. Edit it if you like, then one tap files it, same as any quick note.
 */
export function SharePage() {
  const { search } = useLocation()
  const navigate = useNavigate()
  const send = useQuickFeedback()
  const [shared] = useState(() => readShare(search))
  const [open, setOpen] = useState(true)
  const close = (o: boolean) => {
    setOpen(o)
    if (!o) {
      dropShare(search)
      navigate("/", { replace: true })
    }
  }
  return (
    <>
      <HomePage />
      <TypedNoteDialog
        open={open}
        onOpenChange={close}
        onSend={send}
        initialText={shared.text}
        source={shared.url ? { url: shared.url, title: shared.title } : undefined}
        title="Share to Norte"
        description="Norte files it in the right project. You can move it after."
        placeholder="Add a note, or paste a link"
      >
        {shared.image && (
          <Alert>
            <AlertTitle>Images come with attachments.</AlertTitle>
            <AlertDescription>Text and links work now.</AlertDescription>
          </Alert>
        )}
      </TypedNoteDialog>
    </>
  )
}
