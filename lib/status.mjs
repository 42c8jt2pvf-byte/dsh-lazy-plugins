/**
 * Two-part state vocabulary, borrowed from the ZCode kernel's plugin discovery: `status` says how
 * far the install got, `activation` says whether the capability is live right now. One word
 * cannot carry both — "installed" while a reload is pending is exactly how a caller ends up
 * invoking tools that do not exist yet.
 *
 * Values are the kernel's, so logs and UI read the same across both clients:
 *   status     installed | enabled | alreadyAvailable | skipped | unavailable | failed
 *   activation ready | disabled | needsConfiguration | refreshRequired | failed
 *
 * Pure mapping over the existing `action` vocabulary, so no behaviour changes and old callers
 * keep reading `action`.
 */

export const STATUSES = ['installed', 'enabled', 'alreadyAvailable', 'skipped', 'unavailable', 'failed']
export const ACTIVATIONS = ['ready', 'disabled', 'needsConfiguration', 'refreshRequired', 'failed']

const NEEDS_CONFIGURATION = /\b(needs?[- ]?config|配置|api[- ]?key|token|credential|setup)\b/i

/**
 * Derive { status, activation } from an action result, or undefined for read-only actions.
 * `result` is whatever the action returned; missing fields are treated as unknown, never as OK.
 */
export const normalize = (action, result) => {
  const value = result && typeof result === 'object' ? result : {}
  if (value.error) return { status: 'failed', activation: 'failed' }

  if (action === 'ensure') {
    switch (value.action) {
      case 'already-installed':
      case 'already-covered':
        return { status: 'alreadyAvailable', activation: value.covered === false ? 'disabled' : 'ready' }
      case 'loaded':
        return { status: 'enabled', activation: 'ready' }
      case 'loading':
        return { status: 'installed', activation: 'refreshRequired' }
      case 'would-load':
      case 'needs-choice':
        return { status: 'skipped', activation: 'disabled' }
      case 'no-plugin-needed':
        return { status: 'skipped', activation: 'disabled' }
      case 'no-match':
        return { status: 'unavailable', activation: 'disabled' }
      case 'rejected':
        return { status: 'failed', activation: 'failed' }
      default:
        break
    }
  }

  if (action === 'load' || action === 'adopt' || action === 'update') {
    if (value.skipped) {
      const reason = String(value.reason ?? value.decision ?? '')
      return {
        status: reason === 'risk-blocked' ? 'skipped' : 'skipped',
        activation: 'disabled',
      }
    }
    if (value.alreadyInstalled === true) {
      return value.enabled === true || value.activated === true
        ? { status: 'alreadyAvailable', activation: 'ready' }
        : { status: 'installed', activation: 'disabled' }
    }
    if (value.enabled === true || value.activated === true) {
      // Enabling from inside a session may still need the row reloaded before its tools appear.
      return value.application === 'applied' || value.proxied !== undefined || value.activated === true
        ? { status: 'enabled', activation: 'ready' }
        : { status: 'enabled', activation: 'refreshRequired' }
    }
    if (value.installed === false) return { status: 'failed', activation: 'failed' }
    if (value.name) {
      const hint = String(value.hint ?? value.promptImpact ?? '')
      if (NEEDS_CONFIGURATION.test(hint)) return { status: 'installed', activation: 'needsConfiguration' }
      return { status: 'installed', activation: 'disabled' }
    }
  }

  return undefined
}

/** Attach the derived pair without overwriting a field the action already set. */
export const attach = (action, result) => {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result
  let pair
  try {
    pair = normalize(action, result)
  } catch {
    return result
  }
  if (!pair) return result
  if (result.status === undefined) result.status = pair.status
  if (result.activation === undefined) result.activation = pair.activation
  return result
}
