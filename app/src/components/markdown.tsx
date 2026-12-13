import { lazy, Suspense } from "react"
import { cn } from "cn"

// The renderer (react-markdown, GFM, Mermaid, viewer) loads on demand, so the main entry stays small.
const Rendered = lazy(() => import("./markdown-render"))

/** Safe Markdown: GFM, https images, Mermaid. No raw HTML. Shows the plain text first, so nothing waits. */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <Suspense fallback={<div className={cn("whitespace-pre-wrap", className)}>{children}</div>}>
      <Rendered className={className}>{children}</Rendered>
    </Suspense>
  )
}
