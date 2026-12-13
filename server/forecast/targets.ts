import type { Problem } from '../../shared.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { splitGoal } from '../decomposition.ts'

// Only use a reviewed declaration packet. Never inspect reference implementations,
// source metadata, comments, or generated proof text to compute features.
function plain(text: string) {
  return text
    .replace(/\/-[\s\S]*?-\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}
export function features(p: Problem, definitions = p.definitions ?? '') {
  const statement = plain(p.goal)
    .replace(/^(?:lemma|theorem)\s+[^\s:]+\s*/u, '')
    .replace(/\s*:=\s*by\b[\s\S]*$/, '')
    .trim()
  const prefix = plain(definitions)
  const operators = [...new Set(statement.match(/[≠=<>≤≥∣∈∀∃↔→∧∨+*^%]/gu) ?? [])].sort()
  let splittable = false
  try {
    splittable = !!splitGoal({ ...p, goal: 'theorem target ' + statement }, 5, definitions)
  } catch {
    /* Outside the conservative splitter. */
  }
  const counts = {
    statementChars: statement.length,
    definitionChars: prefix.length,
    binders: (statement.match(/[({⦃\[][^(){}\[\]]*?\s*:/gu) ?? []).length,
    quantifiers: (statement.match(/[∀∃]/gu) ?? []).length,
    connectives: (statement.match(/[→↔∧∨]/gu) ?? []).length,
    operatorKinds: operators.length,
  }
  return {
    schema: 1 as const,
    statementHash: sha(statement.replace(/\s/gu, '')),
    definitionsHash: sha(prefix),
    operators,
    ...counts,
    splittable,
    vector: [...Object.values(counts), Number(splittable)],
  }
}

// Connected components prevent a variant bridging two otherwise distinct modules
// from appearing in both development and evaluation.
export function groups(targets: Problem[], links: [string, string][] = []) {
  const parent = new Map(targets.map((t) => [t.id, t.id]))
  if (parent.size !== targets.length) throw Error('Duplicate target ID')
  function root(id: string): string {
    if (!parent.has(id)) throw Error('Unknown dependency in split')
    let r = id
    while (parent.get(r) !== r) r = parent.get(r)!
    parent.set(id, r)
    return r
  }
  function union(a: string, b: string) {
    const [first, second] = [root(a), root(b)].sort()
    parent.set(second, first)
  }
  const seen = new Map<string, string>()
  for (const t of targets) {
    const keys = ['source:' + t.id.split('.')[0], 'statement:' + features(t).statementHash]
    if (t.source) keys.push('source:' + t.source.split('.')[0])
    if (t.official) keys.push('module:' + t.official.module)
    for (const key of keys) {
      const prior = seen.get(key)
      if (prior) union(prior, t.id)
      seen.set(key, t.id)
    }
  }
  for (const [a, b] of links) union(a, b)
  return new Map(targets.map((t) => [t.id, sha(root(t.id))]))
}
export function split(
  targets: Problem[],
  seed: string,
  seen: Set<string>,
  links: [string, string][] = [],
) {
  const grouped = groups(targets, links)
  const exposed = new Set([...seen].map((id) => grouped.get(id)))
  if (exposed.has(undefined)) throw Error('Exposure list contains a missing target')
  return targets.map((p) => {
    const family = grouped.get(p.id)!
    const holdout =
      !exposed.has(family) && parseInt(sha(seed + '|' + family).slice(0, 8), 16) % 5 === 0
    return {
      target: p.id,
      family,
      split: holdout ? ('holdout' as const) : ('development' as const),
    }
  })
}
type Comparison = 'memory' | 'allocation' | 'diagnostics'
export function exposure(kind: Comparison, calls: number, matches: number[] = []) {
  const reachable = matches.filter((n) => n > 0).length
  const minimum = { memory: 3, allocation: 4, diagnostics: 2 }[kind]
  const reason =
    calls < minimum
      ? 'identical_schedules'
      : kind === 'memory' && !reachable
        ? 'no_retrieval'
        : null
  return {
    possible: !reason,
    reason,
    minimum,
    reachable,
    panel: matches.length,
    reverified: null,
    used: null,
  }
}
type Readiness = {
  engineeringReference?: boolean
  reserveFits?: boolean
  worker?: boolean
  definitionsReady?: boolean
  calls?: number
  hits?: number
  definitions?: string
  domain?: string
}
export function assessTarget(p: Problem | undefined, opts: Readiness = {}) {
  const calls = opts.calls ?? 3
  const blocked = !p
    ? 'target_unavailable'
    : p.official?.reference && !opts.engineeringReference
      ? 'reference_only'
      : p.official &&
          Object.entries(versions).some(
            ([key, value]) => p.official![key as keyof typeof versions] !== value,
          )
        ? 'stale_pins'
        : opts.worker === false
          ? 'checker_unavailable'
          : null
  const defer =
    opts.definitionsReady === false
      ? 'definitions_missing'
      : calls < 1
        ? 'no_final_slot'
        : opts.reserveFits === false
          ? 'insufficient_reserve'
          : null
  const status = blocked ? ('blocked' as const) : defer ? ('defer' as const) : ('eligible' as const)
  const reasons =
    blocked || defer
      ? [blocked ?? defer!]
      : [
          ...(opts.hits === 0 ? ['no_retrieval'] : []),
          p?.official?.reference ? 'engineering_only' : 'static_assessment_only',
        ]
  const target = p
    ? {
        id: p.id,
        cohort: p.official ? p.field : 'development',
        domain: opts.domain ?? (p.official ? null : p.field),
        imports: sha(JSON.stringify(p.official ?? 'Std')),
        features: features(p, opts.definitions),
      }
    : null
  const content = {
    version: 1,
    target,
    status,
    reasons,
    route: status === 'eligible' ? 'single' : null,
    nextCheck: blocked ? 'resolve_prerequisite' : defer ? 'review_inputs' : 'reserve_final_check',
    calls,
    workerChecked: opts.worker !== undefined,
    probability: null,
    interval95: null,
    memory: opts.hits === undefined ? null : exposure('memory', calls, [opts.hits]),
    allocation: exposure('allocation', calls),
    diagnostics: exposure('diagnostics', calls),
  }
  return { ...content, digest: sha(JSON.stringify(content)) }
}
