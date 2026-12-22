import assert from 'node:assert/strict'
import { probe, shape } from '../../server/campaign/structure.ts'
import type { study } from './structure-study.ts'
import { branchPattern } from '../../server/campaign/trials.ts'

// Reproduce the old truncations without looking beyond the old windows.
// a=1 was covered separately by the multiplicity-seven search.
export function checkBaseline(survey: ReturnType<typeof study>['survey']) {
  const rows = survey.tests.filter(
    (t) => t.request.three[0] === 1 && branchPattern(t.request.powers),
  )
  assert.equal(new Set(rows.map((r) => r.request.powers.join(','))).size, 3)
  assert.equal(rows.length, 3)
  for (const { request, result } of rows) {
    assert.deepEqual(request.three, [1, 21])
    assert.equal(request.width, 128)
    assert.equal(result.status, 'window')
    let truncated = 0
    for (let a = 1; a <= 21; a++) {
      const old = probe({ ...request, three: [a, a] })
      if (a >= 2) assert(old.status === 'window' && old.truncated > 0)
      truncated += old.truncated
    }
    assert.equal(truncated, result.truncated)
  }
}
export function completedCases(records: unknown[]) {
  const cases = new Map<string, { a: number; powers: number[] }>()
  for (const row of records) {
    const { request, result } = row as {
      request: unknown
      result: { strategy?: { covered: number[] } }
    }
    for (const a of result.strategy?.covered ?? []) {
      const q = shape.parse(request)
      assert(
        branchPattern(q.powers) &&
          !q.offset &&
          Number.isInteger(a) &&
          a >= 2 &&
          a <= 21 &&
          q.three[0] <= a &&
          q.three[1] >= a,
      )
      cases.set(q.powers.join(',') + '-' + a, { a, powers: q.powers })
    }
  }
  return [...cases.values()]
}

// Check only completed claims, using a separate traversal with no shared
// pruning, modular sieve, width cutoff or terminal pair filter. Each of the
// k remaining prime factors contributes at most 1+1/p to sigma(n)/n.
export function independentCase(a: number, powers: number[], limit: number) {
  return traverse(a, powers, limit, false)
}

// Preserve the first review's traversal and accounting on replay. A separate
// follow-up can skip impossible lower prefixes and defer primality checks.
export function intervalCase(a: number, powers: number[], limit: number) {
  return traverse(a, powers, limit, true)
}

function traverse(a: number, powers: number[], limit: number, intervals: boolean) {
  assert(powers.at(-1) === 1)
  let steps = 0
  const hits: string[] = []
  const exhausted = Symbol()
  function tick() {
    if (steps === limit) throw exhausted
    steps++
  }
  function prime(p: bigint) {
    if (p < 5n || p % 2n === 0n) return false
    for (let d = 3n; d * d <= p; d += 2n) {
      tick()
      if (p % d === 0n) return false
    }
    return true
  }
  function walk(n: bigint, s: bigint, last: bigint, i: number) {
    tick()
    const residual = 3n * n - 2n * s
    if (residual <= 0n) return
    if (i === powers.length - 1) {
      const p = (2n * s - 1n) / residual
      if (p > last && 2n * s * (p + 1n) === 3n * n * p + 1n && prime(p)) hits.push(String(n * p))
      return
    }
    const k = BigInt(powers.slice(i).reduce((x, y) => x + y, 0))
    const e = BigInt(powers[i])
    // A nonfinal factor must leave positive residual even after multiplying
    // the ratio by 1+1/p. Hence p > 2s/residual, strictly even at equality.
    let first = last + 2n
    if (intervals) {
      const floor = (2n * s) / residual
      if (first <= floor) first = floor + 1n + (floor % 2n)
    }
    for (let p = first; ; p += 2n) {
      tick()
      if (2n * s * (p + 1n) ** k <= 3n * n * p ** k) break
      // With one final prime q after p, test integrality before either
      // primality check. Compute sigma(p^e) as a formal geometric sum
      // here, and only accept the identity for two distinct primes.
      if (intervals && i === powers.length - 2) {
        const power = p ** e
        const B = 2n * s * ((power * p - 1n) / (p - 1n))
        const D = 3n * n * power - B
        if (D <= 0n || (B - 1n) % D) continue
        const q = (B - 1n) / D
        if (q > p && B * (q + 1n) === 3n * n * power * q + 1n && prime(p) && prime(q))
          hits.push(String(n * power * q))
        continue
      }
      if (2n * s * (p + 1n) >= 3n * n * p || !prime(p)) continue
      const power = p ** e
      walk(n * power, s * ((power * p - 1n) / (p - 1n)), p, i + 1)
    }
  }
  try {
    const start = 3n ** BigInt(a)
    walk(start, (3n * start - 1n) / 2n, 3n, 0)
  } catch (err) {
    if (err !== exhausted) throw err
    return { status: 'budget', steps, hits }
  }
  return { status: 'complete', steps, hits }
}
export function finishReview(rows: ReturnType<typeof reviewBranches>) {
  const seen = new Set<string>()
  let remaining = 200000000
  return rows
    .filter((row) => {
      const id = [row.a, ...row.powers].join(',')
      assert(!seen.has(id) && !row.hits.length && branchPattern(row.powers))
      seen.add(id)
      return row.status === 'budget'
    })
    .map(({ a, powers }) => {
      const result = intervalCase(a, powers, Math.min(remaining, 30000000))
      assert.equal(result.hits.length, 0, 'Independent branch disagreement')
      remaining -= result.steps
      return { a, powers, ...result }
    })
}

export function reviewBranches(records: unknown[]) {
  let remaining = 200000000
  return completedCases(records).map((c) => {
    const r = independentCase(c.a, c.powers, Math.min(remaining, 30000000))
    remaining -= r.steps
    assert.equal(r.hits.length, 0, 'Independent branch disagreement')
    return { ...c, ...r }
  })
}
