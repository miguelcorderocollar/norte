import type { ProjectStage } from "@shared/model"

/** Plain words for each stage. Shown in the app and to agents. */
export const STAGE_TEXT: Record<ProjectStage, string> = {
  building: "Building: agents decide anything easy to change later. Cards are for money, secrets, data, taste and hard-to-undo choices.",
  live: "Live: real users. Agents ask before user-facing changes, data migrations and anything risky.",
}

/** Small stable fingerprint of what an agent would see. Changes when the stage or guidelines change. */
export function guidelinesStamp(stage: ProjectStage, guidelines: string | null): string {
  const s = `${stage}\n${guidelines ?? ""}`
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0
  return h.toString(36)
}

/** The block `check` shows. Empty when this agent already saw this version. */
export function guidelinesNotice(
  p: { id: string; stage: ProjectStage; guidelines: string | null },
  seenStamp: string | null,
): { text: string; stamp: string } {
  const stamp = guidelinesStamp(p.stage, p.guidelines)
  if (seenStamp === stamp) return { text: "", stamp }
  const g = p.guidelines?.trim()
  const text = `## ${p.id} is ${p.stage === "live" ? "Live" : "Building"}\n${STAGE_TEXT[p.stage]}${g ? `\n\nProject guidelines:\n${g}` : ""}\n\n(Shown once, and again when it changes.)`
  return { text, stamp }
}

/** `ask` reply note: building project, card looks reversible. Warn only; never reject. */
export function stageWarning(stage: ProjectStage | undefined, kind: string | undefined, effort: string | undefined): string {
  if (stage !== "building") return ""
  if ((kind !== "design" && kind !== "ideas") || effort !== "tap") return ""
  return "\n\nHeads up: This project is Building: decide easy-to-change things yourself. The card was created as is. If you can pick a sensible default and change it later, withdraw it and carry on."
}
