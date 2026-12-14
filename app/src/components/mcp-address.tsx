import { Copy01Icon } from "@hugeicons/core-free-icons"
import { cn } from "@/lib/utils"
import { Icon } from "./icons"
import { Button } from "./ui/button"
import { toast } from "./ui/toast"

/** Where agents and apps connect: this Norte's MCP server. */
export const mcpUrl = () => `${typeof window !== "undefined" ? window.location.origin : ""}/mcp`

/** The MCP address with a Copy button. Settings and the welcome tour show the same one. */
export function McpAddress({ className, wrap }: { className?: string; /** Show the whole address over two lines, where there is no room for one. */ wrap?: boolean }) {
  const url = mcpUrl()
  return (
    <div className={cn("flex items-center gap-2 rounded-2xl border bg-muted/40 py-1.5 pr-1.5 pl-3", className)}>
      <code className={cn("min-w-0 flex-1", wrap ? "text-xs leading-snug break-all" : "truncate text-sm")}>{url}</code>
      <Button variant="ghost" size="sm" aria-label="Copy the address" onClick={() => navigator.clipboard.writeText(url).then(() => toast.add({ title: "Copied" }))}>
        <Icon icon={Copy01Icon} data-icon="inline-start" />
        Copy
      </Button>
    </div>
  )
}
