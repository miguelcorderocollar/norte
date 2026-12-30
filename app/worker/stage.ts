import type { Project, ProjectStage } from "@shared/model"

/** Plain words for each stage. Shown in the app and to agents. */
export const STAGE_TEXT: Record<ProjectStage, string> = {
  building: "Building: agents decide anything easy to change later. Cards are for money, secrets, data, taste and hard-to-undo choices.",
  live: "Live: real users. Agents ask before user-facing changes, data migrations and anything risky.",
}

/** Small stable fingerprint of what an agent would see. Changes when the stage or guidelines change. */
export function guidelinesStamp(stage: ProjectStage, guidelines: string | null, extra = ""): string {
  const s = `${stage}\n${guidelines ?? ""}${extra ? `\n${extra}` : ""}`
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0
  return h.toString(36)
}

type Autonomy = Pick<Project, "allowMerge" | "allowDeploy" | "allowProdData" | "allowSpend" | "spendCapUsd">

/** What agents may do without asking. An off toggle means: ask with a card first. */
export function autonomyText(p: Autonomy): string {
  const yn = (on: boolean, what: string) => `${what}: ${on ? "yes" : "no, ask with a card first"}`
  const spend = p.allowSpend ? `spend money: yes${p.spendCapUsd != null ? `, up to $${p.spendCapUsd} a month` : ""}` : "spend money: no, ask with a card first"
  return `Agents may here: ${[yn(p.allowMerge, "merge PRs"), yn(p.allowDeploy, "deploy to production"), yn(p.allowProdData, "change production data"), spend].join("; ")}.`
}

type Silence = Pick<Project, "applyDefaults" | "defaultWaitDays">

/** What no answer means here (#264). Set only in the app. */
export function silenceText(p: Silence): string {
  if (!p.applyDefaults) return "No answer means still waiting: leave what you asked undone and carry on with other work."
  return `No answer by a card's date: go ahead with its default_action${p.defaultWaitDays ? ` (after ${p.defaultWaitDays} day(s) unless you set default_in_days)` : ""}. Until \`check\` says so, carry on with other work.`
}

/** The block `check` shows. Empty when this agent already saw this version. */
export function guidelinesNotice(
  p: { id: string; stage: ProjectStage; guidelines: string | null } & Partial<Autonomy & Silence>,
  seenStamp: string | null,
): { text: string; stamp: string } {
  const a = p.allowMerge === undefined ? null : `${autonomyText(p as Autonomy)}\n${silenceText(p as Silence)}`
  const stamp = guidelinesStamp(p.stage, p.guidelines, a ?? "")
  if (seenStamp === stamp) return { text: "", stamp }
  const g = p.guidelines?.trim()
  const text = `## ${p.id} is ${p.stage === "live" ? "Live" : "Building"}\n${STAGE_TEXT[p.stage]}${a ? `\n${a}` : ""}${g ? `\n\nProject guidelines:\n${g}` : ""}\n\n(Shown once, and again when it changes.)`
  return { text, stamp }
}

/** Images past this many on a card get a gentle note. Not a limit: the hard cap is elsewhere. */
export const IMAGES_NOTE_AFTER = 3

/** `ask` reply note: more than three images. Note only; the card is still created. */
export function imageCountNote(count: number): string {
  if (count <= IMAGES_NOTE_AFTER) return ""
  return `\n\nHeads up: This card has ${count} images. Usually one is enough to decide, and three is plenty. The card was created as is. Next time attach only the ones that show something different, and say why in details.`
}

/** `ask` reply note: building project, card looks reversible. Warn only; never reject. */
export function stageWarning(stage: ProjectStage | undefined, kind: string | undefined, effort: string | undefined): string {
  if (stage !== "building") return ""
  if ((kind !== "design" && kind !== "ideas") || effort !== "tap") return ""
  return "\n\nHeads up: This project is Building: decide easy-to-change things yourself. The card was created as is. If you can pick a sensible default and change it later, withdraw it and carry on."
}
