import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { countingReduction } from './exploration.ts'
import type { Query, Checked } from './ladder-lean.ts'
import { declaration, importLine, type Target, type Split } from './assembly.ts'

type Weight = {
  a: number
  b: number
  c: number
  period: number
  divisors: number[]
  cutoff: number
}

// Search for floor weights w(n) = n + ⌊n/P⌋ - Σ ⌊n/d⌋. Balance makes
// w periodic. Screening every residue avoids trusting sampled values.
// For the corresponding combination of log factorials, the candidate
// leading coefficient is log(∏ d^(P/d) / P) / P. Compare to log 4 via
// integer powers. This only screens the coefficients, not the asymptotic.
function powers({ a, b, c, period, cutoff }: Weight) {
  const x = (b * c - a) * cutoff,
    y = a * period
  function gcd(x: number, y: number): number {
    return y ? gcd(y, x % y) : x
  }
  const g = gcd(x, y)
  return [x / g, y / g]
}
export function weightSearch(a: number, b: number, c: number, limit = 30): Weight | null {
  assert([a, b, c].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 999) && b < a && a < b * c)
  assert(Number.isInteger(limit) && limit >= 1 && limit <= 30)
  for (let p = 2; p <= limit; p++) {
    const ds = Array.from({ length: p - 2 }, (_, i) => i + 2).filter((d) => p % d === 0)
    for (const x of ds)
      for (const y of ds)
        for (const z of ds) {
          if (x >= y || y >= z || p / x + p / y + p / z !== p + 1) continue
          const divisors = [x, y, z]
          const values = Array.from(
            { length: p },
            (_, i) =>
              i +
              1 -
              Math.floor((i + 1) / x) -
              Math.floor((i + 1) / y) -
              Math.floor((i + 1) / z) +
              Math.floor((i + 1) / p),
          )
          if (!values.every((v) => v === 0 || v === 1)) continue
          const cutoff = values.indexOf(0) + 1
          const w = { a, b, c, period: p, divisors, cutoff }
          const [l, r] = powers(w)
          const product = divisors.reduce((n, d) => n * BigInt(d) ** BigInt(p / d), 1n)
          if (product ** BigInt(l) > BigInt(p) ** BigInt(l) * 4n ** BigInt(r)) return w
        }
  }
  return null
}
export function weightEvidence(t: Target, w: Weight) {
  assert.deepEqual(weightSearch(w.a, w.b, w.c), w)
  const p = w.period
  const left = 'n + n / ' + p
  const right = w.divisors.map((d) => 'n / ' + d).join(' + ')
  const [l, r] = powers(w)
  const product = w.divisors.map((d) => d + ' ^ ' + p / d).join(' * ')
  const statement = `(∀ n : ℕ, ${right} ≤ ${left} ∧ ${left} ≤ ${right} + 1 ∧ (0 < n → n < ${w.cutoff} → ${left} = ${right} + 1)) ∧ ((${product} : ℕ) ^ ${l} > ${p} ^ ${l} * 4 ^ ${r})`
  const body = `constructor
· intro n
  have h : n % ${p} < ${p} := Nat.mod_lt _ (by decide)
  generalize hm : n % ${p} = r at *
  interval_cases r <;> omega
norm_num`
  return importLine(t) + declaration(t, 'psWeight', statement, body) + '#print axioms psWeight\n'
}

export const counting = {
  key: 'prime-counting-01',
  limits: { calls: 6, tokens: 390000, seconds: 10800 },
} as const

// A closed set of public declarations. Never interpolate a writer request.
export const signatureNames = [
  'Nat.exists_infinite_primes',
  'Nat.mem_primesLE',
  'Nat.primesLE_card_eq_primeCounting',
  'Chebyshev.theta_eq_sum_primesLE_log',
  'Chebyshev.theta_le_psi',
  'Chebyshev.psi_le',
  'Chebyshev.psi_mono',
  'Chebyshev.psi_sub_theta_le_mul_sqrt',
  'Chebyshev.psi_eq_sum_Icc',
  'ArithmeticFunction.vonMangoldt_sum',
  'ArithmeticFunction.vonMangoldt_nonneg',
  'Nat.succ_div',
  'Nat.div_div_eq_div_mul',
  'Finset.sum_Ioc_succ_top',
  'Stirling.log_stirlingSeq_formula',
  "Stirling.stirlingSeq'_antitone",
  'Stirling.log_stirlingSeq_bounded_by_constant',
  'Stirling.tendsto_stirlingSeq_sqrt_pi',
  'Real.log_two_lt_d9',
  'Real.log_two_gt_d9',
  'Real.log_three_gt_d9',
  'Real.log_five_gt_d9',
  'Real.isLittleO_log_id_atTop',
] as const
export const signatureSource = (module: string) =>
  'import ' + module + '\n\n' + signatureNames.map((n) => '#check ' + n + '\n').join('')
export function parseSignatures(status: number, out: string) {
  assert.equal(status, 0)
  const messages = out
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert(messages.every((m) => m.severity === 'warning' || m.severity === 'information'))
  const infos = messages.filter((m) => m.severity === 'information')
  assert.equal(infos.length, signatureNames.length)
  return signatureNames
    .map((name, i) => {
      const found = infos.filter(
        (m) => m.fileName === 'Helper.lean' && m.pos?.line === i + 3 && m.pos.column === 0,
      )
      assert.equal(found.length, 1)
      const text = found[0].data
      assert(
        typeof text === 'string' &&
          text.length < 1200 &&
          (text.startsWith(name + ' ') || text.startsWith(name + '.{')),
      )
      return text
    })
    .join('\n')
}

export async function countingSupport(
  t: Target,
  parent: Split,
  split: Split,
  check: (q: Query, fresh?: boolean) => Promise<Checked>,
) {
  const route = countingReduction(t, parent)
  assert(route)
  assert.deepEqual(split, route.split)
  const { a, b, c } = route.window
  const w = weightSearch(a, b, c)
  assert(w)
  const code = weightEvidence(t, w)
  const signatures = signatureSource(t.module)
  const checks = [route.control, code, signatures]
  const reports = []
  for (const source of checks) {
    const result = await check(
      { id: t.id, kind: source === signatures ? 'signatures' : 'helper', code: source },
      true,
    )
    assert.equal(result.source, sha(source))
    if (!result.ok) return null
    reports.push(result.log)
  }
  const local = code
    .slice(code.indexOf('theorem psWeight'), code.indexOf('#print axioms'))
    .trim()
    .replace('theorem psWeight', 'have hw')
  return [
    'New assignment. The following material was checked in the pinned import. No previous attempts are supplied. The goal uses natural division. Aim to prove a genuine prime count increase. Chaining arbitrary primes from a factor-two interval does not guarantee this.',
    'A finite search found a balanced floor weight. The arithmetic below is checked. Include the proof inline if used. No analytic consequences are assumed.',
    local,
    'Possible approach to investigate: sum the weight at floor(x/d) against the von Mangoldt function. Compare the resulting combination of log factorials with psi using the cutoff. The integer power comparison screens the prospective leading coefficient against the log 4 tail. You must justify all sum identities, estimates, limits, rounding and the transition from psi to primes. You may use a different rigorous argument.',
    'Signatures from this import',
    reports[2],
  ].join('\n')
}
