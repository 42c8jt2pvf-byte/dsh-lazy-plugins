/**
 * Who may install: a subagent inherits the lead's tool set, and every schema it carries is paid on
 * every step of its own loop. The ZCode kernel draws the line harder — `includePluginDiscovery`
 * refuses `taskType === "subagent_child"` outright. This reproduces that policy as a knob:
 *
 *   full        — today's behaviour, nothing changes (default)
 *   search-only — a subagent may look (suggest/search/resolve/list/…), never install or invoke
 *   off         — a subagent may not call this tool at all; report the need to the lead instead
 *
 * Pure on purpose: the caller does the (cheap) agent classification, this decides.
 */

export const SUBAGENT_MODES = ['full', 'search-only', 'off']

/** Actions that only read the market: safe for a subagent that must not change the profile. */
export const SEARCH_ACTIONS = new Set([
  'search', 'suggest', 'list', 'advise', 'verify', 'outdated', 'recipes', 'resolve', 'settings', 'diag',
])

/**
 * Decide whether one call is refused.
 * Returns undefined when allowed, else `{ blocked: true, mode, reason, allowed }`.
 */
export const subagentDecision = (mode, action, isSubagent) => {
  const resolved = SUBAGENT_MODES.includes(String(mode)) ? String(mode) : 'full'
  if (resolved === 'full' || !isSubagent) return undefined
  if (resolved === 'search-only' && SEARCH_ACTIONS.has(String(action))) return undefined
  return {
    blocked: true,
    mode: resolved,
    reason: resolved === 'off' ? 'subagent-lazy-plugin-disabled' : 'subagent-install-forbidden',
    allowed: resolved === 'search-only' ? [...SEARCH_ACTIONS] : [],
  }
}
