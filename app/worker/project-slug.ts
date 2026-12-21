import { me, type Env } from "./env"
import { now, slugify } from "./util"

/**
 * Renaming a project's slug (#255). The slug is `projects.id`, so a rename moves every row that points at the
 * old id to the new one, and keeps the old id in `project_aliases`. Every place that takes a project from an
 * agent, a URL or a query string resolves it with `resolveProjectId`, so the old slug keeps working.
 */

/**
 * SQL for "the project this slug stands for", with one bound value (the slug, `ph` is its placeholder). An alias is
 * never also a project id, so "the alias's project, else the slug itself" is right, and filters that use it need no
 * extra query: `c.project_id = ${projectRef()}`.
 */
export const projectRef = (ph = "?") =>
  `(SELECT coalesce((SELECT a.project_id FROM project_aliases a WHERE a.alias = v.s), v.s) FROM (SELECT ${ph} AS s) v)`

/**
 * The project id a slug or name stands for: the id itself when it exists, else the project it is an alias of.
 * Unknown slugs come back slugified, so callers that create projects or say "not found" work as before.
 * Visibility isn't checked here: the queries that use the id filter by who can see it.
 */
export async function resolveProjectId(env: Env, raw: string): Promise<string> {
  const slug = slugify(raw)
  const r = await env.DB.prepare(
    `SELECT coalesce((SELECT id FROM projects WHERE id = ?1), (SELECT project_id FROM project_aliases WHERE alias = ?1)) AS id`,
  )
    .bind(slug)
    .first<{ id: string | null }>()
  return r?.id ?? slug
}

/** Like `resolveProjectId`, for optional inputs. */
export const resolveOptional = async (env: Env, raw: string | undefined | null) => (raw ? resolveProjectId(env, raw) : undefined)

export async function listAliases(env: Env, projectId: string): Promise<string[]> {
  const { results } = await env.DB.prepare(`SELECT alias FROM project_aliases WHERE project_id = ? ORDER BY created_at DESC, alias`)
    .bind(projectId)
    .all<{ alias: string }>()
  return results.map((r) => r.alias)
}

export type SlugResult = { ok: true; id: string; from: string } | { ok: false; status: 400 | 403 | 404 | 409; error: string }

/** Columns of `projects`, read once per isolate: a rename copies all of them, so a column added later isn't lost. */
let projectColumns: string[] | null = null
async function columns(env: Env) {
  if (!projectColumns) {
    const { results } = await env.DB.prepare(`PRAGMA table_info("projects")`).all<{ name: string }>()
    projectColumns = results.map((r) => r.name)
  }
  return projectColumns
}

/** Tables with a `project_id` that follows its project. Views (access, search meta) read these, so they follow too. */
const PROJECT_TABLES = ["cards", "feedback_threads", "project_members", "project_icons", "events", "voice_call_actions"] as const

/**
 * The owner gives a project a new slug. `raw` is slugified ("Dino Dash" becomes "dino-dash"). One batch, one
 * transaction: copy the project row to the new id, move every row that points at it, keep the old id as an
 * alias (and move the aliases it already had), then delete the old row. Foreign keys stay valid at each step.
 * Taking back one of the project's own aliases swaps them.
 */
export async function renameProjectSlug(env: Env, id: string, raw: string): Promise<SlugResult> {
  if (!/[a-z0-9]/i.test(raw.normalize("NFKD"))) return { ok: false, status: 400, error: "A slug needs at least one letter or number." }
  const slug = slugify(raw)
  const [owner, taken] = await env.DB.batch([
    env.DB.prepare(`SELECT person FROM projects WHERE id = ? AND id IN (SELECT project_id FROM project_access WHERE person = ?)`).bind(id, me(env)),
    env.DB.prepare(`SELECT (SELECT 1 FROM projects WHERE id = ?1) AS project, (SELECT project_id FROM project_aliases WHERE alias = ?1) AS alias_of`).bind(slug),
  ])
  const o = owner.results[0] as { person: string } | undefined
  if (!o) return { ok: false, status: 404, error: "Not found" }
  if (o.person !== me(env)) return { ok: false, status: 403, error: "Only the project's owner can change its slug." }
  if (slug === id) return { ok: true, id, from: id }
  const t = taken.results[0] as { project: number | null; alias_of: string | null }
  if (t.project) return { ok: false, status: 409, error: `The slug "${slug}" is taken by another project. Pick another one.` }
  if (t.alias_of && t.alias_of !== id) return { ok: false, status: 409, error: `The slug "${slug}" is an old slug of another project, so agents still use it. Pick another one.` }

  const cols = await columns(env)
  const list = cols.map((c) => `"${c}"`).join(", ")
  const values = cols.map((c) => (c === "id" ? "?1" : `"${c}"`)).join(", ")
  await env.DB.batch([
    // Taking back an old slug: it stops being an alias.
    env.DB.prepare(`DELETE FROM project_aliases WHERE alias = ?`).bind(slug),
    env.DB.prepare(`INSERT INTO projects (${list}) SELECT ${values} FROM projects WHERE id = ?2`).bind(slug, id),
    ...PROJECT_TABLES.map((table) => env.DB.prepare(`UPDATE ${table} SET project_id = ? WHERE project_id = ?`).bind(slug, id)),
    // What each agent last saw: no row can be on the new id yet, but replace rather than fail if one somehow is.
    env.DB.prepare(`UPDATE OR REPLACE agent_guidelines_seen SET project_id = ? WHERE project_id = ?`).bind(slug, id),
    env.DB.prepare(`UPDATE project_aliases SET project_id = ? WHERE project_id = ?`).bind(slug, id),
    env.DB.prepare(`INSERT INTO project_aliases (alias, project_id, created_at) VALUES (?, ?, ?)`).bind(id, slug, now()),
    env.DB.prepare(`DELETE FROM projects WHERE id = ?`).bind(id),
  ])
  return { ok: true, id: slug, from: id }
}

/** The owner removes an old slug. It stops resolving, and a new project may take it. */
export async function removeAlias(env: Env, projectId: string, alias: string): Promise<{ ok: true } | { ok: false; status: 403 | 404; error: string }> {
  const r = await env.DB.prepare(
    `SELECT p.person FROM project_aliases a JOIN projects p ON p.id = a.project_id
     WHERE a.alias = ? AND a.project_id = ? AND p.id IN (SELECT project_id FROM project_access WHERE person = ?)`,
  )
    .bind(alias, projectId, me(env))
    .first<{ person: string }>()
  if (!r) return { ok: false, status: 404, error: "Not found" }
  if (r.person !== me(env)) return { ok: false, status: 403, error: "Only the project's owner can remove an old slug." }
  await env.DB.prepare(`DELETE FROM project_aliases WHERE alias = ? AND project_id = ?`).bind(alias, projectId).run()
  return { ok: true }
}
