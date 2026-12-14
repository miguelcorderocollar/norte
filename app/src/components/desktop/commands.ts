import { useMemo } from "react"
import { useNavigate } from "react-router"
import { BubbleChatIcon, ChartHistogramIcon, Folder01Icon, Home01Icon, InboxIcon, KeyboardIcon, Mic01Icon, Moon02Icon, PencilEdit02Icon, Settings01Icon, Sun03Icon, Target02Icon, Task01Icon, UserCircleIcon } from "@hugeicons/core-free-icons"
import type { HugeiconsIconProps } from "@hugeicons/react"
import { useProjects } from "@/lib/api"
import { useTheme } from "../theme-provider"

export type Command = {
  id: string
  label: string
  /** Extra words to match on. */
  words?: string
  icon: HugeiconsIconProps["icon"]
  /** The key, or sequence ("G H"), that does the same, shown at the end of the row. */
  keys?: string
  /** Shown before you type anything. */
  pinned?: boolean
  run: () => void
}

/** Things the shell does that the palette can ask for: the palette only says what, the shell does it. */
export type ShellCommand = "new-note" | "voice-note" | "shortcuts"
const EVENT = "norte:command"
export const sendShellCommand = (c: ShellCommand) => window.dispatchEvent(new CustomEvent<ShellCommand>(EVENT, { detail: c }))
export function onShellCommand(fn: (c: ShellCommand) => void) {
  const handler = (e: Event) => fn((e as CustomEvent<ShellCommand>).detail)
  window.addEventListener(EVENT, handler)
  return () => window.removeEventListener(EVENT, handler)
}

/** The command palette's list (⌘K on a desktop): pages, projects and a few actions. */
export function useCommands(enabled: boolean): Command[] {
  const navigate = useNavigate()
  const projects = useProjects(enabled)
  const { setTheme } = useTheme()
  return useMemo(() => {
    if (!enabled) return []
    const go = (id: string, label: string, to: string, icon: Command["icon"], keys: string | undefined, words?: string): Command => ({ id, label, icon, keys, words, pinned: true, run: () => navigate(to) })
    return [
      go("home", "Home", "/", Home01Icon, "G H"),
      go("focus", "Focus", "/focus", Target02Icon, "G F", "answer queue next"),
      go("cards", "Cards", "/cards", InboxIcon, "G C", "waiting browse"),
      go("tasks", "Tasks", "/cards?tab=tasks", Task01Icon, "G T", "to-do"),
      go("notes", "Notes", "/notes", BubbleChatIcon, "G N", "feedback threads"),
      go("projects", "Projects", "/projects", Folder01Icon, "G P"),
      go("settings", "Settings", "/settings", Settings01Icon, "G S", "preferences"),
      go("stats", "Stats", "/settings/stats", ChartHistogramIcon, undefined, "numbers charts"),
      go("profile", "Profile", "/settings/profile", UserCircleIcon, undefined, "account me name sign out role"),
      { id: "new-note", label: "New note", words: "write feedback", icon: PencilEdit02Icon, keys: "N", pinned: true, run: () => sendShellCommand("new-note") },
      { id: "voice-note", label: "Voice note", words: "record microphone talk feedback", icon: Mic01Icon, keys: "V", pinned: true, run: () => sendShellCommand("voice-note") },
      { id: "shortcuts", label: "Keyboard shortcuts", words: "keys help", icon: KeyboardIcon, keys: "?", run: () => sendShellCommand("shortcuts") },
      { id: "theme-light", label: "Light theme", words: "appearance mode", icon: Sun03Icon, run: () => setTheme("light") },
      { id: "theme-dark", label: "Dark theme", words: "appearance mode", icon: Moon02Icon, run: () => setTheme("dark") },
      { id: "theme-system", label: "Match the system theme", words: "appearance mode auto", icon: Sun03Icon, run: () => setTheme("system") },
      ...(projects.data ?? []).flatMap((p): Command[] => [
        { id: `p-cards-${p.id}`, label: `${p.name}: cards`, words: "project", icon: InboxIcon, run: () => navigate(`/cards?project=${p.id}`) },
        { id: `p-open-${p.id}`, label: `${p.name}: project`, words: "settings guidelines", icon: Folder01Icon, run: () => navigate(`/projects/${p.id}`) },
      ]),
    ]
  }, [enabled, navigate, projects.data, setTheme])
}
