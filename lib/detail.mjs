/**
 * Response-size projection for retrieval results.
 *
 * The market has 14.6k rows and every extra field is paid on each call that pages through them.
 * Claude Code's tool search and Anthropic's search_tools both expose a detail level for exactly
 * this reason (names -> names+descriptions -> full schema cut 150k tokens to 2k). DSH already
 * ships one fixed shape; this adds the missing knob without changing the default.
 *
 * Levels:
 *   names   — name/title/score/installed: enough to pick a candidate or build a second query.
 *   summary — today's shape, byte-for-byte (default, so nothing changes for existing callers).
 *   full    — summary plus the untruncated description when the sidecar has one, and the
 *             routing fields a caller needs to decide without a second fetch.
 */

export const DETAILS = ['names', 'summary', 'full']

export const DEFAULT_DETAIL = 'summary'

/**
 * Project rows for one detail level.
 * `options.descriptionOf(name)` supplies the untruncated description (sidecar map), if any.
 */
export const projectRows = (rows, detail = DEFAULT_DETAIL, options = {}) => {
  if (!Array.isArray(rows)) return []
  if (!rows.length) return rows
  const mode = DETAILS.includes(String(detail)) ? String(detail) : DEFAULT_DETAIL
  // summary is the historical shape: return the rows untouched so no caller can observe a change.
  if (mode === 'summary') return rows
  const descriptionOf = typeof options.descriptionOf === 'function' ? options.descriptionOf : undefined
  return rows.map((row) => {
    if (!row || typeof row !== 'object') return row
    if (mode === 'names') {
      const small = { name: row.name, title: row.title }
      if (row.matchScore !== undefined) small.matchScore = row.matchScore
      if (row.installed !== undefined) small.installed = row.installed
      return small
    }
    const full = { ...row }
    const untruncated = descriptionOf?.(row.name)
    if (untruncated) full.description = untruncated
    return full
  })
}

/** Rough byte cost of a level, used by tests and `advise`-style reporting. */
export const detailCost = (rows, detail, options) => JSON.stringify(projectRows(rows, detail, options)).length
