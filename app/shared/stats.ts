/** What GET /api/stats returns. Times are epoch milliseconds. */
export type StatsWeek = { start: number; answered: number; tasks: number; feedback: number }
export type AnswerTimeRow = { id: string; name: string; count: number; avgMs: number; medianMs: number }
export type Stats = {
  weeks: StatsWeek[]
  totals: { answered: number; tasks: number; feedback: number }
  answerTime: { count: number; avgMs: number; medianMs: number; byProject: AnswerTimeRow[]; byKind: AnswerTimeRow[] }
  /** Cards that ended with an answer from the user vs the agent going ahead with its default. */
  outcomes: { answered: number; defaulted: number; declined: number }
}
