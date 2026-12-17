// Compare evidence about the witness choices, never reject a proposed proof by shape.
import { sha } from '../../verifier/official/pins.ts'
import {
  primeVariables,
  inequalities,
  validateBranch,
  type Branch,
  type Expr,
} from './counterexample-search.ts'

function gcd(a: bigint, b: bigint): bigint {
  return b ? gcd(b, a % b) : a
}
export function strategy(branch: Branch) {
  validateBranch(branch)
  const primes = primeVariables(branch)
  if (primes.size < 3) return null
  // x < y and k*y ≤ j*x. Take the strongest bound for each ordered pair
  // before looking for two successive uses of the same multiplier.
  const rows = inequalities({ ...branch, goal: 'False' })
  const edges: { x: number; y: number; key: string }[] = []
  for (const x of primes)
    for (const y of primes) {
      if (x === y) continue
      const pair = rows.filter((r) => r.coeff.every((v, i) => i === x || i === y || v === 0n))
      if (!pair.some((r) => r.coeff[x] > 0n && r.coeff[x] === -r.coeff[y] && r.constant > 0n))
        continue
      const upper = pair.filter(
        (r) => r.coeff[y] > 0n && -r.coeff[x] > r.coeff[y] && r.constant >= 0n,
      )
      upper.sort((a, b) => {
        const d = a.coeff[y] * b.coeff[x] - b.coeff[y] * a.coeff[x]
        return d < 0n ? -1 : d > 0n ? 1 : Number(b.constant > 0n) - Number(a.constant > 0n)
      })
      if (!upper.length) continue
      const { coeff, constant } = upper[0],
        n = -coeff[x],
        d = coeff[y],
        g = gcd(n, d)
      edges.push({ x, y, key: String(n / g) + '/' + String(d / g) + (constant ? ' strict' : '') })
    }
  const keys = edges
    .filter((a) => edges.some((b) => a.y === b.x && a.x !== b.y && a.key === b.key))
    .map((e) => e.key)
  return keys.length ? 'prime-chain ' + [...new Set(keys)].sort().join(',') : null
}

// Canonicalize the conjunction of premises and the negated goal. A direct
// argument and a proof by contradiction can therefore describe the same gap.
// Refuse partial projections, nonlinear terms and unsupported logical forms.
export function inferenceKey(branch: Branch) {
  validateBranch(branch)
  if (branch.omitted) return null
  const primes = new Set<number>()
  let count = 0
  function include(e: Expr, neg: boolean): boolean {
    if (typeof e === 'string') return neg ? e === 'False' : e === 'True'
    if (!Array.isArray(e)) return false
    if (e[0] === 'not') return include(e[1], !neg)
    if (e[0] === (neg ? 'or' : 'and')) return include(e[1], neg) && include(e[2]!, neg)
    if (e[0] === 'prime' && !neg && typeof e[1] === 'string') {
      primes.add(branch.vars.indexOf(e[1]))
      return true
    }
    if (e[0] === 'lt' || e[0] === 'le') count++
    else if (e[0] === (neg ? 'ne' : 'eq')) count += 2
    else return false
    return true
  }
  if (!branch.premises.every((e) => include(e, false)) || !include(branch.goal, true)) return null
  const rows = inequalities(branch)
  if (!count || count !== rows.length) return null
  const scaled = rows.map(({ coeff, constant }) => {
    const g = coeff.reduce((g, x) => gcd(g, x < 0n ? -x : x), 0n) || 1n
    // Integer lhs allows rounding the constant up after dividing by gcd.
    return {
      coeff: coeff.map((x) => String(x / g)),
      constant: String(constant / g + (constant % g > 0n ? 1n : 0n)),
    }
  })
  let best = ''
  function order(prefix: number[], rest: number[]) {
    if (rest.length) {
      for (const i of rest)
        order(
          [...prefix, i],
          rest.filter((j) => i !== j),
        )
      return
    }
    const constraints = scaled.map(
      (r) => prefix.map((i) => r.coeff[i]).join(',') + ':' + r.constant,
    )
    const key =
      prefix.map((i) => (primes.has(i) ? 'p' : 'n')).join('') +
      '|' +
      [...new Set(constraints)].sort().join('|')
    if (!best || key < best) best = key
  }
  order(
    [],
    branch.vars.map((_, i) => i),
  )
  return 'linear ' + sha(best)
}
