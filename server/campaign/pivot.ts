// A route is a hypothesis about proof structure. Only a full verifier pass can
// establish success. Neither diagnostics nor a conditional reduction do so.
import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { direct, splitPlan, type Target, type Split } from './assembly.ts'
import { hash } from './manifest.ts'
import { measuredSites } from './ladder-recovery.ts'
import type { Checked } from './ladder-lean.ts'

export const pivot = {
  key: 'pivot-01',
  ids: ['Erdos1010.erdos_1010.variants.rademacher', 'Erdos1198.erdos_1198.variants.hindman'],
  limits: { calls: 5, tokens: 325000, seconds: 7200 },
  total: { calls: 10, tokens: 650000, seconds: 14400 },
  writerSeconds: 1800,
  reserve: 1800 + 4 * 380 + 120,
} as const

// Specialize a natural parameter by residue and eliminate the floors. Refuse
// nested/shadowed binders. Lean, not this matcher, must certify the reduction.
function residues(t: Target, goal: string): Split | null {
  const m = goal.match(/^∀ ([A-Za-z]\w*) : ℕ, (.+)$/u)
  if (!m) return null
  const [, x, body] = m
  if (body.includes('psK') || !body.includes(x + ' / 2') || body.includes(' ' + x + ' :'))
    return null
  const symbol = new RegExp('(?<![\\p{L}\\p{N}_\\.])' + x + '(?![\\p{L}\\p{N}_\\x27])', 'gu')
  const square = new RegExp(symbol.source + ' \\^ 2 / 4\\b', 'gu')
  const half = new RegExp(symbol.source + ' / 2\\b', 'gu')
  const quadratic = square.test(body)
  const branches: string[] = []
  const facts = ['2 * psK', '2 * psK + 1'].map((value, i) => {
    const polynomial = i ? 'psK ^ 2 + psK' : 'psK ^ 2'
    const normalized = body
      .replace(square, '(' + polynomial + ')')
      .replace(half, 'psK')
      .replace(symbol, '(' + value + ')')
    const steps = ['have psHalf : (' + value + ') / 2 = psK := by omega']
    if (quadratic) {
      steps.push(
        'have psSquare : (' + value + ') ^ 2 / 4 = ' + polynomial + ' := by',
        '  rw [show (' + value + ') ^ 2 = 4 * (' + polynomial + ') + ' + i + ' by ring]',
        '  omega',
      )
    }
    steps.push(
      'rw [' + (quadratic ? 'psSquare, ' : '') + 'psHalf]',
      'exact psFact' + (i + 1) + ' psK',
    )
    branches.push('· ' + steps.join('\n  '))
    return '∀ psK : ℕ, ' + normalized
  })
  if (facts.some((f) => f.includes('/'))) return null
  return splitPlan(
    t,
    [
      'intro ' + x,
      'obtain ⟨psK, rfl | rfl⟩ : ∃ k : ℕ, ' +
        x +
        ' = 2 * k ∨ ' +
        x +
        ' = 2 * k + 1 := ⟨' +
        x +
        ' / 2, by omega⟩',
      ...branches,
    ].join('\n'),
    facts,
  )
}

// Instead of guessing a color, pass to a set and its complement. Preserve
// the existential witness, its predicates and the quantified test objects.
function partition(t: Target, goal: string): Split | null {
  const m = goal.match(
    /^∀ (\w+) : (\S+) → Fin 2, (∃ \w+ : [^,]+, )(.+? ∧ )∃ (\w+) : Fin 2, (∀ (\w+) : [^,]+, [^→]+ → )(\w+) (\(.+\)) = (\w+)$/u,
  )
  if (!m) return null
  const [, f, domain, witness, conditions, color, tests, index, fn, arg, value] = m
  if (f !== fn || color !== value || goal.includes('psSet') || /[∨∀∃]/u.test(conditions))
    return null
  const attrs = conditions
    .match(/∧/gu)!
    .map((_, i) => 'psH' + i)
    .join(', ')
  const prefix = 'psWitness, ' + attrs + ', '
  const fact =
    '∀ psSet : Set ' +
    domain +
    ', ' +
    witness +
    conditions +
    '((' +
    tests +
    arg +
    ' ∈ psSet) ∨ (' +
    tests +
    arg +
    ' ∉ psSet))'
  return splitPlan(
    t,
    [
      'intro ' + f,
      'obtain ⟨' + prefix + 'psIn | psOut⟩ := psFact1 {x | ' + f + ' x = 0}',
      '· exact ⟨' + prefix + '0, psIn⟩',
      '· refine ⟨' + prefix + '1, ?_⟩',
      '  intro ' + index + ' psTest',
      '  have psNe := psOut ' + index + ' psTest',
      '  simp only [Set.mem_setOf_eq] at psNe',
      '  omega',
    ].join('\n'),
    [fact],
  )
}
export function propose(t: Target) {
  const goal = t.goal.trim().replace(/\s+/gu, ' ')
  return residues(t, goal) ?? partition(t, goal)
}

// A bounded sketch, not a parser. Track typed intermediate claims separately
// from proof tactics and library names. Unknown structure is not a new method.
const methods = {
  induction: /\b(?:induction|strongRecOn|strong_induction_on|Nat\.rec|WellFounded)\b/,
  extremal:
    /\b(?:exists_max_image|exists_min_image|sInf|sSup|IsLeast|IsGreatest|Nat\.find|Maximal)\b/,
  counting: /\b(?:card_bij|card_bij'|card_congr|card_filter|sum_comm|sum_bij|sum_fiberwise)\b|∑/,
  partition: /\b(?:partition|compl|disjoint_union|mem_setOf_eq|Even|Odd|even_or_odd)\b|ᶜ|∉/,
  transport: /\b(?:Equiv|Embedding|IsIso|Isomorph|map_rel_iff|preimage)\b/,
  recursion: /\b(?:iterate|choose|choose_spec|succRec|recOn|extraction|StrictMono)\b/,
}
function normalize(s: string) {
  return s
    .replace(/(?<![\p{L}\p{M}\p{N}_.])[\p{Ll}][\p{L}\p{M}\p{N}_']*/gu, '_')
    .replace(/\s+/gu, '')
    .replaceAll('(', '')
    .replaceAll(')', '')
}
function sketch(proof: string) {
  const lines = proof.split('\n')
  const claims: { line: number; end: number; type: string; key: string }[] = []
  for (const [i, line] of lines.entries()) {
    const m = line.match(
      /^(\s*)(?:[·]\s+)?(?:have|suffices|let)\s+(?:[\p{L}\p{M}\p{N}_']+\s*)?(?:\([^()]*\)\s*)*:(?!=)(.*)$/u,
    )
    if (!m) continue
    let raw = m[2]
    for (
      let j = i + 1;
      j < Math.min(i + 6, lines.length) &&
      !raw.includes(':=') &&
      lines[j].search(/\S/) > m[1].length;
      j++
    )
      raw += ' ' + lines[j].trim()
    const type = raw.split(':=')[0].trim().slice(0, 320)
    let end = i + 1
    while (end < lines.length && (!lines[end].trim() || lines[end].search(/\S/) > m[1].length))
      end++
    if (type) claims.push({ line: i, end, type, key: normalize(type) })
  }
  return {
    claims,
    methods: Object.entries(methods)
      .filter(([, re]) => re.test(proof))
      .map(([name]) => name),
  }
}
type Observation = ReturnType<typeof observe>
export function observe(t: Target, proof: string, v: Checked) {
  assert.equal(sha(direct(t, proof)), v.source)
  const { claims, methods } = sketch(proof)
  const sites = measuredSites(v)
  const text = v.probe?.feedback ?? v.feedback ?? v.log
  const issue = v.ok
    ? 'accepted'
    : /heartbeats|timeout|maximum recursion depth/i.test(text)
      ? 'resource'
      : /unknown (?:constant|identifier|field)|invalid field|has no field/i.test(text)
        ? 'reference'
        : /unexpected token|unexpected identifier|expected token|invalid syntax/i.test(text)
          ? 'syntax'
          : sites?.length
            ? 'located'
            : 'unmeasured'
  const offset = direct(t, 'skip').split('\n').length - 1
  const lines = proof.split('\n')
  const blockers = new Set<string>()
  for (const [line] of sites ?? []) {
    const pos = line - offset
    if (pos < 0 || pos >= lines.length) continue
    for (const claim of claims) if (claim.line <= pos && pos < claim.end) blockers.add(claim.key)
  }
  return {
    target: hash(t),
    source: v.source,
    issue,
    errors: issue === 'resource' || !sites?.length ? null : sites.length,
    methods,
    claims: [...new Set(claims.map((x) => x.key))],
    blockers: [...blockers],
    outline: claims
      .filter((x) => blockers.has(x.key))
      .slice(0, 3)
      .map((x) => x.type),
  }
}
export function changed(previous: Observation[], next: Observation) {
  const has = (k: 'claims' | 'methods', x: string) => previous.some((p) => p[k].includes(x))
  if (next.blockers.some((x) => previous.some((p) => p.blockers.includes(x)))) return false
  return (
    next.methods.some((x) => !has('methods', x)) ||
    next.claims.some((x) => x.length >= 5 && !has('claims', x))
  )
}
export function decide(history: Observation[], alternative: boolean) {
  const current = history.at(-1)!
  if (current.issue === 'accepted') return { action: 'verified', reason: 'original' }
  const prior = history.slice(0, -1)
  if (!prior.length) return { action: 'repair', reason: 'initial_feedback' }
  const last = prior.at(-1)!
  const stalled = alternative ? 'stop' : 'switch'
  // Give a new class of failure one correction, without letting alternation
  // between technical failures renew the search indefinitely.
  const recent = history.slice(-3)
  if (
    recent.length === 3 &&
    recent[0].issue !== recent[1].issue &&
    recent[1].issue !== current.issue
  ) {
    const measured = recent.flatMap((x) => (x.errors === null ? [] : [x.errors]))
    if (measured.length < 2 || measured.every((n) => n >= measured[0]))
      return { action: stalled, reason: 'mixed_stall' }
  }
  if (current.issue === 'reference' || current.issue === 'syntax' || current.issue === 'resource') {
    if (
      last.issue !== current.issue ||
      (current.errors !== null && last.errors !== null && current.errors < last.errors)
    )
      return { action: 'repair', reason: 'technical_feedback' }
    return { action: stalled, reason: current.issue }
  }
  if (prior.some((p) => p.source === current.source))
    return { action: stalled, reason: 'duplicate' }
  if (current.issue === 'unmeasured' || last.issue !== 'located') {
    return last.issue === current.issue
      ? { action: stalled, reason: 'unmeasured' }
      : { action: 'repair', reason: 'new_diagnostic' }
  }
  if (
    current.errors !== null &&
    current.errors < Math.min(...prior.filter((p) => p.issue === 'located').map((p) => p.errors!))
  )
    return { action: 'repair', reason: 'fewer_sites' }
  return {
    action: stalled,
    reason: current.blockers.some((x) => last.blockers.includes(x)) ? 'same_claim' : 'no_reduction',
  }
}

// Suggest the checked implication only if the writer has not already tried
// that representation. Neither branch supplies a proof of its premises.
export function redirect(t: Target, history: Observation[], reason: string, proposal: Split) {
  assert(history.every((h) => h.target === hash(t)))
  assert.deepEqual(splitPlan(t, proposal.proof, proposal.facts), proposal)
  const used = history.some(
    (x) =>
      proposal.facts.some((f) => x.claims.includes(normalize(f))) ||
      (proposal.facts[0].includes('psSet') &&
        x.claims.some((s) => s.includes('Setℕ') && s.includes('∉'))) ||
      (proposal.proof.includes('psHalf') &&
        x.claims.some((s) => s.includes('2*_') && s.includes('/2'))),
  )
  const outlines = [...new Set(history.flatMap((x) => x.outline))].slice(-3)
  const strategy = history.some((x) => x.methods.includes('induction'))
    ? 'Seek an extremal object or a double count instead of repeating the induction.'
    : 'Consider a minimal counterexample or a recursive invariant with a strictly smaller instance.'
  return [
    'Start a different mathematical approach. The previous session stalled (' + reason + ').',
    'Internally develop two alternatives with different intermediate claims and choose the strongest. ' +
      strategy,
    reason === 'reference'
      ? 'Eliminate the unavailable API by proving a primitive substitute.'
      : '',
    reason === 'resource' ? 'Isolate expensive steps as typed claims with explicit arguments.' : '',
    !used
      ? [
          'One optional Lean-checked implication follows. Its premises are UNSOLVED. To use it prove each as a local have named psFact1, psFact2 as applicable. The names do not already exist. Use classical if needed. Discard it if it does not help.',
          ...proposal.facts.map((f, i) => 'psFact' + (i + 1) + ' : ' + f),
          proposal.proof,
        ].join('\n')
      : '',
    'Prove the original in full. Make the key new invariant explicit as a typed have when practical.',
    outlines.length
      ? 'Untrusted failed claim types to avoid (not assumptions):\n' + outlines.join('\n')
      : '',
  ]
    .filter(Boolean)
    .join('\n')
}
