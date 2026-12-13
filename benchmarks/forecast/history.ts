// Local development evidence only. No raw provider output, tactic text or database paths in the ledger.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { byId } from '../../server/official.ts'
import { problems } from '../../server/problems.ts'
import { features, groups } from '../../server/forecast/targets.ts'
import { group } from '../../server/forecast/statistics.ts'
import type { ForecastRow } from '../../server/forecast/models.ts'
import type { Problem } from '../../shared.ts'
import { assertPinned, oma } from '../../verifier/official/pins.ts'
import { dashboard } from './history-dashboard.ts'
import { diagnostics } from './history-diagnostics.ts'
import { team } from './history-team.ts'
import { hash, settle, type HistoryInput, type Import } from './history-ledger.ts'

function metadata() {
  type Item = { id: string; fields: string[]; difficulty?: number }
  const data = new Map<string, Item>()
  try {
    assertPinned()
    const items: Item[] = JSON.parse(readFileSync(join(oma, 'data/catalog.json'), 'utf8')).problems
    for (const item of items) data.set(item.id, item)
  } catch {
    // Private data and the pinned catalogue can be absent independently.
  }
  return data
}
function materialize(
  entry: HistoryInput,
  problem: Problem | undefined,
  family: string | undefined,
  catalog: ReturnType<typeof metadata>,
) {
  const { definitions, problem: id, ...source } = entry
  const item = catalog.get(id)
  const {
    source: kind,
    protocol,
    arm,
    worker,
    model,
    effort,
    agents,
    hardware,
    budget,
    minutes,
    tokenLimit,
  } = entry
  const scope =
    'legacy-' +
    hash({
      kind,
      protocol,
      arm,
      worker,
      model,
      effort,
      agents,
      hardware,
      budget,
      minutes,
      tokenLimit,
    })
  const x = problem ? features(problem, definitions) : undefined
  const target = x?.statementHash ?? hash(id)
  const support = !!(problem?.official && !problem.official.reference && item && entry.audited)
  const timing = settle({ ...entry, started: entry.started ?? 0 }, entry.events)
  const end = Math.max(0, ...entry.events.map((e) => e.ended ?? e.started))
  return {
    ...source,
    ...timing,
    scope,
    family: family ?? hash(id),
    target,
    declaration: hash(id),
    definitionsHash: x?.definitionsHash,
    vector: x?.vector ?? [],
    cohort: problem?.official ? problem.field.toLowerCase() : 'engineering',
    domain: item?.fields ?? (problem ? [problem.field] : []),
    difficulty: item?.difficulty ?? null,
    eligible: support,
    wallLowerBoundSeconds: timing.wallSeconds ?? Math.max(0, end - (entry.started ?? 0)) / 1000,
    observed: timing.observed && support,
    verified: timing.verified && support,
    interrupted:
      entry.started !== null && (entry.ended === null || (timing.interrupted && !entry.exclusion)),
    boundaries: support ? timing.boundaries : [],
  }
}
export type HistoryRun = ReturnType<typeof materialize>

// A six-call policy observed at call three is still a six-call policy.
// Later costs and diagnoses never enter the as-of features.
function windows(r: HistoryRun): ForecastRow[] {
  if (!r.eligible) return []
  const rows: ForecastRow[] = []
  const { id, target, scope, family, cohort, difficulty } = r
  const initial = { calls: 0, tokens: 0, seconds: 0, helpers: 0, finalChecks: 0, verified: false }
  const wave = r.source.startsWith('diagnostics-') ? r.agents : 1
  const horizons = [...new Set([1, 3, 6, r.budget])].filter((h) => h <= r.budget && h % wave === 0)
  for (const b of [initial, ...r.boundaries]) {
    if (
      b.verified ||
      b.seconds >= r.minutes * 60 ||
      (r.tokenLimit !== null && b.tokens >= r.tokenLimit)
    )
      break
    for (const horizon of horizons.filter((h) => h > b.calls)) {
      const next = r.boundaries.find(
        (x) => x.calls === horizon || (x.verified && x.calls <= horizon),
      )
      const end = next ?? (r.observed ? r.boundaries.at(-1) : undefined)
      const inBudget =
        end &&
        end.seconds <= r.minutes * 60 &&
        (r.tokenLimit === null || end.tokens <= r.tokenLimit)
      rows.push({
        id,
        target,
        scope,
        family,
        cohort,
        difficulty,
        split: 'development',
        horizon,
        boundary: b.calls,
        features: [...r.vector, b.helpers, b.finalChecks, b.seconds, b.tokens],
        costStratum: r.vector[0] + r.vector[1] <= 500 ? 'short' : 'long',
        calls: end ? end.calls - b.calls : null,
        tokens: end ? end.tokens - b.tokens : null,
        seconds: end ? end.seconds - b.seconds : null,
        solved: end ? !!(inBudget && end.verified) : null,
      })
    }
  }
  return rows
}

function counts(runs: HistoryRun[], invalid = 0) {
  const sum = (f: (r: HistoryRun) => number) => runs.reduce((n, r) => n + f(r), 0)
  const count = (f: (r: HistoryRun) => boolean) => runs.filter(f).length
  const verified = runs.filter((r) => r.verified)
  const missingUsage = sum((r) => r.missingUsage)
  const knownTokens = sum((r) => r.knownTokens)
  const knownWallSeconds = sum((r) => Math.round(1000 * r.wallLowerBoundSeconds)) / 1000
  return {
    assigned: runs.length,
    eligible: count((r) => r.eligible),
    attempted: count((r) => r.calls > 0),
    completed: count((r) => r.ended !== null),
    observed: count((r) => r.observed),
    verified: verified.length,
    targets: new Set(runs.map((r) => r.target)).size,
    families: new Set(runs.map((r) => r.family)).size,
    verifiedTargets: new Set(verified.map((r) => r.target)).size,
    verifiedFamilies: new Set(verified.map((r) => r.family)).size,
    acceptedSlots: sum((r) => r.events.filter((e) => e.proof).length),
    finalChecks: sum((r) => r.finalChecks),
    helpers: sum((r) => r.helpers),
    reserved: sum((r) => r.reserved),
    calls: sum((r) => r.calls),
    knownTokens,
    tokens: missingUsage || invalid ? null : knownTokens,
    missingUsage,
    knownWallSeconds,
    wallSeconds:
      invalid || runs.some((r) => r.started !== null && r.ended === null) ? null : knownWallSeconds,
    interrupted: count((r) => r.interrupted),
    invalid,
    excluded: count((r) => !!r.exclusion && r.exclusion !== 'unstarted'),
    deferred: count((r) => r.exclusion === 'unstarted'),
    knownModelSeconds: sum((r) => Math.round(r.knownModelSeconds * 1000)) / 1000,
    knownCheckerSeconds: sum((r) => Math.round(r.knownCheckerSeconds * 1000)) / 1000,
  }
}

export function inventory(root: string) {
  const entries = new Map<string, HistoryInput>()
  const reasons = new Set<string>()
  const parents: string[] = []
  let invalid = 0
  function ingest(label: string, read: () => Import) {
    try {
      const d = read()
      invalid += d.invalid
      parents.push(...d.parents)
      d.reasons.forEach((r) => reasons.add(r))
      for (const r of d.entries) {
        const prior = entries.get(r.id)
        if (prior) {
          prior.audited = false
          prior.exclusion = 'duplicate_run_id'
          invalid++
          reasons.add('duplicate_run_id')
        } else entries.set(r.id, r)
      }
    } catch {
      invalid++
      reasons.add(label + '_audit_unavailable_or_invalid')
    }
  }
  const tmp = mkdtempSync(join(tmpdir(), 'proofswarm-inventory-'))
  try {
    for (const stage of ['pilot', 'revision', 'study'] as const)
      ingest('diagnostics-' + stage, () => diagnostics(root, stage))
    const dir = join(root, 'team')
    const specs = existsSync(dir)
      ? readdirSync(dir)
          .filter((f) => /\.(panel|design)\.json$/.test(f))
          .sort()
      : []
    if (!specs.length) reasons.add('team_missing')
    for (const spec of specs) ingest('team', () => team(root, tmp, spec))
    ingest('dashboard', () => dashboard(root, tmp))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  const targets = new Map<string, Problem>()
  for (const r of entries.values()) {
    const problem = byId(r.problem) ?? problems.find((p) => p.id === r.problem)
    if (problem) targets.set(problem.id, problem)
  }
  const grouped = groups([...targets.values()])
  const catalog = entries.size ? metadata() : new Map()
  const ledger = [...entries.values()].map((r) =>
    materialize(r, targets.get(r.problem), grouped.get(r.problem), catalog),
  )
  const rows = ledger.flatMap(windows)
  const totals = counts(ledger, invalid)
  if (!rows.length) reasons.add('no_audited_history')
  if (totals.missingUsage) reasons.add('missing_usage')
  if (ledger.length) reasons.add('legacy_hardware_and_setup_unknown')
  const sources = [...group(ledger, (r) => r.source)].map(([source, runs]) => ({
    source,
    ...counts(runs),
  }))
  const strata = [...group(ledger, (r) => r.scope + '|' + r.cohort)].map(([, runs]) => {
    const {
      scope,
      source,
      protocol,
      model,
      effort,
      agents,
      arm,
      cohort,
      hardware,
      worker,
      budget,
      minutes,
      tokenLimit,
    } = runs[0]
    return {
      scope,
      source,
      protocol,
      model,
      effort,
      agents,
      arm,
      cohort,
      hardware,
      worker,
      budget,
      minutes,
      tokenLimit,
      ...counts(runs),
    }
  })
  const report = {
    version: 1 as const,
    totals,
    sources,
    groups: strata,
    reasons: [...reasons].sort(),
    parents: parents.sort(),
    ledger,
    rows,
  }
  return { ...report, digest: hash(report) }
}
