/**
 * One JSON line per decision -- the audit trail the local plugin-on-demand skill kept in
 * _tmp/plugin-ensure-<task>/decisions.jsonl and DSH lacked. Without it, "why did the loader pick
 * that plugin / refuse this one" can only be answered by re-running the query and hoping the
 * market index has not moved; with it, the 4.8k-need corpus can be replayed against real
 * production decisions instead of hand-built fixtures.
 *
 * Pure on purpose: formatting is the part worth testing, and the caller keeps the IO.
 */

/** Fields kept, in this order, so lines from different versions stay diffable. */
export const FIELDS = [
  'at', 'action', 'need', 'pick', 'top', 'status', 'activation', 'risk', 'recall',
  'judgedConfidence', 'skippedRecentFailures', 'ms', 'error',
]

const MAX_TEXT = 160
const MAX_ARRAY = 5

const clean = (value) => String(value ?? '')
  .replace(/[\r\n\t]+/g, ' ')
  .trim()
  .slice(0, MAX_TEXT)

/** Build the log record from a tool result without knowing each action's shape. */
export const summarize = (fields = {}) => {
  const pick = fields.pick?.name ?? fields.pick?.title ?? fields.pick ?? fields.tool
  let top
  if (Array.isArray(fields.candidates)) {
    top = fields.candidates.slice(0, MAX_ARRAY).map((row) => {
      if (typeof row === 'string') return row
      const name = String(row?.name ?? '?')
      const score = String(Math.round(Number(row?.matchScore) || 0))
      return name + ':' + score
    })
  }
  return {
    at: fields.at ?? new Date().toISOString(),
    action: fields.action,
    need: fields.need === undefined ? undefined : clean(fields.need),
    pick: pick === undefined || pick === null ? undefined : clean(pick),
    top,
    status: fields.status,
    activation: fields.activation,
    risk: fields.risk?.level ?? fields.risk,
    recall: fields.recall,
    judgedConfidence: Number.isFinite(Number(fields.judgedConfidence)) ? Number(fields.judgedConfidence) : undefined,
    skippedRecentFailures: fields.skippedRecentFailures || undefined,
    ms: Number.isFinite(Number(fields.ms)) ? Math.round(Number(fields.ms)) : undefined,
    error: fields.error === undefined ? undefined : clean(fields.error),
  }
}

/** Serialize one record. Undefined fields are dropped, order follows FIELDS. */
export const lineFor = (record = {}) => {
  const ordered = {}
  for (const key of FIELDS) {
    let value = record[key]
    if (value === undefined || value === null || value === '') continue
    // Defensive: a caller may hand over raw text, and one stray newline per record is enough to
    // break a line-oriented reader.
    if (typeof value === 'string') value = value.replace(/[\r\n\t]+/g, ' ').slice(0, MAX_TEXT)
    if (key === 'ms') value = Math.round(Number(value))
    if (key === 'at') value = String(value)
    ordered[key] = value
  }
  return JSON.stringify(ordered) + '\n'
}

/** Whether the log needs rotating at this size. */
export const shouldRotate = (bytes, limitBytes = 4 * 1024 * 1024) => Number(bytes) >= Number(limitBytes)

/** Parse a log back for evaluation; ignores a torn final line. */
export const parseLog = (text) => String(text ?? '')
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    try {
      return JSON.parse(line)
    } catch {
      return undefined
    }
  })
  .filter(Boolean)
