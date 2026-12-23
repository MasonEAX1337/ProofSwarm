import { helper, type Target } from '../../server/campaign/assembly.ts'
import { query } from '../../server/campaign/ladder-lean.ts'
import { hash } from '../../server/campaign/manifest.ts'
import assert from 'node:assert/strict'
import {
  byMultiplicity,
  synthesize,
  cycles,
  type OnInterrupted,
} from '../../server/campaign/structure.ts'
import type { Card } from '../../server/campaign/director.ts'
import { control } from './structure-control.ts'

export function study(k = 7, allowance = 200_000_000, interrupted?: OnInterrupted) {
  const allocation = Math.floor(allowance * 0.4)
  const primary = byMultiplicity(k, allocation)
  const independent = control(k, allocation)
  const survey = synthesize(Math.min(k, 6), allowance - 2 * allocation, interrupted)
  return {
    k,
    residues: cycles(),
    allowance,
    primary,
    control: independent,
    survey,
    steps: primary.steps + independent.steps + survey.steps,
  }
}

export function summaryCard(s: ReturnType<typeof study>): Card {
  assert.equal(s.primary.status, 'complete')
  assert.equal(s.control.status, 'complete')
  assert.deepEqual(s.primary.hits, s.control.hits)
  assert(s.steps <= s.allowance)
  assert(s.survey.tests.every((t) => !t.result.candidate))
  const patterns = s.survey.tests.filter((t) => t.request.three[0] === 1)
  const labels = (status: string) =>
    patterns
      .filter((t) => t.result.status === status)
      .map((t) => t.request.powers.join(''))
      .join(', ')
  return {
    id: 's1',
    mode: 'challenge',
    status: 'experiment',
    sources: [],
    feedback:
      'Prior offline evidence for the two-hyperperfect problem, advisory only. Two independently implemented traversals checked all odd numbers with total prime multiplicity at most ' +
      s.k +
      ' without a size cutoff. Only hits ' +
      s.primary.hits.join(', ') +
      ' are in the proposed family. A separate old search found no exception through 10^18. Earlier writers failed to produce a witness. Develop a new approach. For 3^a times increasing primes >3 with exponent patterns listed as digits, a=1..21, the modular sieve excluded ' +
      labels('excluded') +
      '. Incomplete windows of width 128: ' +
      labels('window') +
      '. Budget stops: ' +
      labels('budget') +
      '. Partial scans do not exclude a pattern. The recurrence for sigma(p^e) modulo 3 repeats from exponent ' +
      s.residues.start +
      ' with period ' +
      s.residues.period +
      '. Rows starting at exponent zero, columns for p=1,2 mod 3: ' +
      JSON.stringify(s.residues.rows) +
      '. The product must equal 2 mod 3.',
  }
}

// Generate only the finite modular part of an exclusion. Applying it to
// an actual factorization still requires a multiplicativity argument.
const intro = '∀ n : ℕ, HyperperfectNumber.IsHyperperfect 2 n → '
export function certificates(s: ReturnType<typeof study>) {
  const total = '((∑ d ∈ n.properDivisors, d) + n) % 3'
  return s.survey.tests.flatMap(({ request: q, result: r }) => {
    if (q.three[0] !== 0 || q.powers.length > 2 || r.status !== 'excluded' || r.excluded[3] !== 1)
      return []
    const xs = q.powers.map((_, i) => 'x' + i)
    const factors = q.powers.map(
      (e, i) =>
        '(' +
        Array.from({ length: e + 1 }, (_, j) => (j === 0 ? '1' : xs[i] + '.val ^ ' + j)).join(
          ' + ',
        ) +
        ')',
    )
    const fact =
      '∀ ' +
      xs.join(' ') +
      ' : Fin 3, ' +
      xs.map((x) => x + ' ≠ 0 → ').join('') +
      total +
      ' ≠ (' +
      factors.join(' * ') +
      ') % 3'
    const proof = [
      'intro n h',
      'have hs : ' + total + ' = 2 := by',
      '  have h1 := h.2.1',
      '  have h2 := h.2.2',
      '  omega',
      'rw [hs]',
    ].join('\n')
    return [{ powers: q.powers, fact, proof }]
  })
}

export function certificateQueries(t: Target, s: ReturnType<typeof study>) {
  const claims = certificates(s)
  assert(claims.length)
  const fact = intro + claims.map((c) => '(' + c.fact + ')').join(' ∧ ')
  const build = (body: string) =>
    query(t, helper(t, { target: hash(t), proof: '', facts: [fact] }, 0, body), 'helper')
  const split = claims.length > 1 ? '\nrefine ⟨' + claims.map(() => '?_').join(', ') + '⟩' : ''
  return {
    positive: build(claims[0].proof + split + '\nall_goals decide'),
    negative: build('skip'),
    count: claims.length,
  }
}
