/**
 * Pre-install risk assessment for a plugin package — the gate the local `plugin-on-demand`
 * skill had (static scan of hooks/.mcp/.lsp/install scripts) and DSH was missing: this market
 * installs arbitrary npm/git packages by name, and nothing inspected what was about to run.
 *
 * Two pure inputs, so a synthetic test can prove every rule without touching the network:
 *   assessManifest(pkg)  — the package.json object
 *   assessPaths(entries) — archive entry paths (tar listing), any order
 *
 * Levels mean exactly one thing:
 *   high   — code runs at install time (npm lifecycle scripts) or a process is spawned by the
 *            harness on load (MCP server declarations). Installing is a decision, not a default.
 *   medium — larger surface: native build, hooks, LSP server, executables, prompt-injection
 *            material (agents/skills that become instructions), or a big dependency tree.
 *   low    — metadata-only plugin: JavaScript/JSON/Markdown with no lifecycle or spawn surface.
 *
 * Deliberately NOT a sandbox and NOT a safety proof: it reads names, not code. A clean report
 * means "nothing obvious", never "trusted".
 */

const LIFECYCLE_HIGH = ['preinstall', 'install', 'postinstall']
const LIFECYCLE_MEDIUM = ['prepare', 'prepublish', 'prepublishOnly', 'prepack']
const NATIVE_HINTS = [/(^|\/)binding\.gyp$/, /\.node$/, /(^|\/)CMakeLists\.txt$/]
const EXECUTABLE_DIRS = [/^bin\//, /^scripts\//]
const INSTRUCTION_DIRS = [/^agents?\//, /^skills?\//, /^commands\//, /^prompts?\//]
const HOOK_HINTS = [/^hooks?\//, /(^|\/)\.dsh\/hooks\//]
const LSP_HINTS = [/\.lsp[^/]*$/, /(^|\/)language[-_]server/i]

const norm = (value) => String(value ?? '').replace(/\\/g, '/')

/** Classify one package.json. Returns { level, findings }. */
export const assessManifest = (manifest) => {
  const findings = []
  const pkg = manifest && typeof manifest === 'object' ? manifest : {}
  const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {}
  for (const name of LIFECYCLE_HIGH) {
    if (typeof scripts[name] === 'string' && scripts[name].trim()) {
      findings.push({ level: 'high', code: 'lifecycle-script', detail: `scripts.${name}: ${scripts[name].slice(0, 120)}` })
    }
  }
  for (const name of LIFECYCLE_MEDIUM) {
    if (typeof scripts[name] === 'string' && scripts[name].trim()) {
      findings.push({ level: 'medium', code: 'build-script', detail: `scripts.${name}` })
    }
  }
  // The harness reads these fields to decide what the plugin may do.
  if (pkg.mcpServers && Object.keys(pkg.mcpServers).length) {
    findings.push({ level: 'high', code: 'declares-mcp', detail: `mcpServers: ${Object.keys(pkg.mcpServers).slice(0, 6).join(', ')}` })
  }
  if (pkg.hooks && Object.keys(pkg.hooks).length) {
    findings.push({ level: 'medium', code: 'declares-hooks', detail: `hooks: ${Object.keys(pkg.hooks).slice(0, 6).join(', ')}` })
  }
  if (pkg.dsh?.client || pkg.dsh?.panel || pkg.client) {
    findings.push({ level: 'medium', code: 'client-ui', detail: 'ships browser UI code (runs in the Web GUI)' })
  }
  const deps = Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.optionalDependencies ?? {}) }).length
  if (deps > 40) findings.push({ level: 'medium', code: 'dependency-tree', detail: `${deps} runtime dependencies` })
  if (pkg.engines?.dsh === undefined) {
    findings.push({ level: 'low', code: 'no-engines-dsh', detail: 'declares no engines.dsh range' })
  }
  return { level: worstOf(findings), findings, dependencies: deps }
}

/** Classify an archive listing. `entries` may be strings or {path} objects. */
export const assessPaths = (entries) => {
  const paths = (Array.isArray(entries) ? entries : [])
    .map((entry) => norm(typeof entry === 'string' ? entry : entry?.path))
    .filter((path) => path && !path.endsWith('/'))
  // Strip the leading "package/" that npm tarballs carry, so rules match either layout.
  const rel = paths.map((path) => path.replace(/^[^/]+\//, ''))
  const findings = []
  const hit = (rules) => rel.filter((path) => rules.some((rule) => rule.test(path)))
  const native = hit(NATIVE_HINTS)
  if (native.length) findings.push({ level: 'medium', code: 'native-build', detail: native.slice(0, 4).join(', ') })
  const hooks = hit(HOOK_HINTS)
  if (hooks.length) findings.push({ level: 'medium', code: 'ships-hooks', detail: hooks.slice(0, 4).join(', ') })
  const languageServers = hit(LSP_HINTS)
  if (languageServers.length) findings.push({ level: 'medium', code: 'ships-lsp', detail: languageServers.slice(0, 4).join(', ') })
  const executables = hit(EXECUTABLE_DIRS)
  if (executables.length) findings.push({ level: 'medium', code: 'ships-executables', detail: executables.slice(0, 4).join(', ') })
  const instructions = hit(INSTRUCTION_DIRS)
  if (instructions.length) findings.push({ level: 'low', code: 'ships-instructions', detail: instructions.slice(0, 4).join(', ') })
  if (rel.some((path) => path === '.mcp.json')) findings.push({ level: 'high', code: 'ships-mcp-config', detail: '.mcp.json' })
  return { level: worstOf(findings), findings, files: rel.length }
}

/** Combine two assessments; the worst finding wins. */
export const combineAssessments = (first, second) => {
  const findings = [...(first?.findings ?? []), ...(second?.findings ?? [])]
  return {
    level: worstOf(findings),
    findings,
    files: second?.files,
    dependencies: first?.dependencies,
  }
}

/** Rank `low < medium < high`; no findings is low. */
export const worstOf = (findings) => {
  let level = 'low'
  for (const finding of findings ?? []) {
    if (finding?.level === 'high') return 'high'
    if (finding?.level === 'medium') level = 'medium'
  }
  return level
}

/** Whether a scan at this level blocks an automatic install. */
export const blocksInstall = (level, mode) => {
  if (mode === 'off') return false
  if (mode === 'auto') return level === 'high'
  return false
}
