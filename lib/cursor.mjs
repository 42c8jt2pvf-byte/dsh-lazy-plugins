/**
 * Opaque pagination cursors, borrowed from the ZCode kernel's plugin search: a page token binds
 * the query and the index revision that produced it, so a page can never be stitched onto a
 * different catalogue. The kernel names the failure `plugin_search_cursor_expired`; we keep the
 * same token so a caller that meets both clients reads one vocabulary.
 *
 * Why not `offset` alone: an offset survives an index refresh, so "page 3" can silently shift and
 * repeat or skip rows. Binding the revision turns that silent corruption into an explicit error.
 */
import { createHash } from 'node:crypto'

export const CURSOR_ERROR = 'plugin_search_cursor_expired'

/** Short, stable fingerprint of the query text (not reversible, no secrets). */
export const fingerprint = (value) => createHash('sha256').update(String(value ?? '')).digest('hex').slice(0, 16)

/** Build a page token. `revision` is any stable index identity (etag / generatedAt). */
export const encodeCursor = ({ revision, query, offset = 0, detail = '', limit = 0 } = {}) => Buffer
  .from(JSON.stringify({ v: 1, r: String(revision ?? ''), q: fingerprint(query), o: Math.max(0, Number(offset) || 0), d: String(detail ?? ''), l: Number(limit) || 0 }), 'utf8')
  .toString('base64url')

/** Parse a page token; undefined when it is malformed or from another version. */
export const decodeCursor = (token) => {
  try {
    const parsed = JSON.parse(Buffer.from(String(token ?? ''), 'base64url').toString('utf8'))
    if (!parsed || parsed.v !== 1 || typeof parsed.o !== 'number') return undefined
    return parsed
  } catch {
    return undefined
  }
}

/**
 * Why a token cannot be honoured: 'malformed' | 'revision' | 'query' | undefined (usable).
 * Unknown revisions are treated as different: a caller must re-run the search rather than guess.
 */
export const cursorRejection = (decoded, { revision, query } = {}) => {
  if (!decoded) return 'malformed'
  if (String(decoded.r ?? '') !== String(revision ?? '')) return 'revision'
  if (decoded.q !== fingerprint(query)) return 'query'
  return undefined
}
