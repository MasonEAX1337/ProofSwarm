// Discrete, deterministic experiments. A request carries bounded data only.
// A candidate is numerical evidence, never a Lean verdict.
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'

const decimal = z.string().regex(/^(?:[1-9][0-9]{0,11}|1000000000000)$/)
const ceiling = z.string().regex(/^(?:[1-9][0-9]{0,17}|1000000000000000000)$/)
export const maxWork = 200_000_000
export const request = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('check'), n: decimal }),
  z.strictObject({
    kind: z.literal('search'),
    steps: z.int().min(1).max(maxWork),
    limit: ceiling.default('1000000000000'),
  }),
])
export type Request = z.infer<typeof request>
type Value = { n: string; properSum: string; exponent?: number; factors?: number[][] }
export type Result = {
  request: Request
  steps: number
  status: 'candidate' | 'fails_equality' | 'in_family' | 'no_witness' | 'budget'
  value?: Value
  family: string[]
}

// Every nonterminal p has at least one larger prime after it. If k>=3
// then p^3<=N. For k=2, p<6A and A p^2<=N imply p^3<6N. Therefore
// two million covers every nonterminal prime through N=10^18.
function sieve() {
  const composite = new Uint8Array(2_000_001),
    primes: number[] = []
  for (let p = 2; p < composite.length; p++) {
    if (composite[p]) continue
    primes.push(p)
    for (let i = p * p; i < composite.length; i += p) composite[i] = 1
  }
  return primes
}
let primes: number[] = []
function lowerBound(p: number) {
  let l = 1,
    r = primes.length
  while (l < r) {
    const mid = (l + r) >> 1
    if (primes[mid] < p) l = mid + 1
    else r = mid
  }
  return l
}
function prime(n: bigint, tick: () => void) {
  if (n < 2n) return false
  assert(n <= 1_000_000_000_000n)
  const q = Number(n)
  for (const p of primes) {
    if (p * p > q) break
    tick()
    if (q % p === 0) return false
  }
  return true
}
// Independent of the prime-product recurrence. Pair every proper divisor
// with its complement, avoid double-counting square roots and test membership
// in the exact family from the target statement.
function inspect(n: bigint, tick: () => void) {
  let sum = n > 1n ? 1n : 0n
  for (let d = 2n; d * d <= n; d++) {
    tick()
    if (n % d === 0n) sum += d + (d * d === n ? 0n : n / d)
  }
  const value: Value = { n: String(n), properSum: String(sum) }
  if (n <= 1n || n !== 2n * sum - 1n) return { status: 'fails_equality', value } as const
  for (let m = 1, p = 3n; p <= n; m++, p *= 3n) {
    tick()
    const q = 3n * p - 2n
    if (p * q === n && prime(q, tick)) {
      value.exponent = m
      return { status: 'in_family', value } as const
    }
  }
  return { status: 'candidate', value } as const
}

export function experiment(input: unknown, remaining = maxWork): Result {
  assert(Number.isSafeInteger(remaining) && remaining > 0 && remaining <= maxWork)
  const spec = request.parse(input)
  if (!primes.length) primes = sieve()
  const result: Result = { request: spec, steps: 0, status: 'no_witness', family: [] }
  const budget = Math.min(remaining, spec.kind === 'check' ? maxWork : spec.steps)
  const exhausted = Symbol()
  function tick() {
    if (result.steps >= budget) throw exhausted
    ++result.steps
  }
  if (spec.kind === 'check') {
    try {
      return Object.assign(result, inspect(BigInt(spec.n), tick))
    } catch (e) {
      if (e !== exhausted) throw e
      result.status = 'budget'
      return result
    }
  }
  const limit = BigInt(spec.limit)
  const path: number[][] = []
  function hit(n: bigint, q: bigint, e: number) {
    if (!prime(q, tick)) return
    const independent = inspect(n, tick)
    assert(independent.status !== 'fails_equality', 'Independent sum mismatch')
    if (independent.status === 'in_family') result.family.push(String(n))
    else {
      result.status = 'candidate'
      result.value = { ...independent.value, factors: [...path, [Number(q), e]] }
    }
  }
  // A is an odd product of increasing prime powers. B=2σ(A), D=3A-B.
  // Appending one copy of the last prime q takes D to qD-B. To finish at
  // -1 immediately, q=(B-1)/D. With repeated copies, the first residual
  // must be strictly between 0 and D, forcing q=floor(B/D)+1.
  function visit(A: bigint, B: bigint, next: number, remaining: number) {
    tick()
    const D = 3n * A - B
    const min = BigInt(primes[next - 1])
    if (remaining === 1) {
      const q = (B - 1n) / D
      if (q > min && q * D === B - 1n && A * q <= limit) hit(A * q, q, 1)
      if (result.value || B % D === 0n) return
      const p = B / D + 1n
      if (p <= min) return
      let n = A * p,
        d = p * D - B
      for (let e = 2; n * p <= limit && d > 0n; e++) {
        tick()
        n *= p
        d = d * p - B
        if (d === -1n) hit(n, p, e)
      }
      return
    }
    // Proper prefixes have positive residual. If k primes remain, the
    // possible multiplicative gain is below (p/(p-1))^k. Bernoulli gives
    // the necessary upper bound p < 3Ak/D for the smallest such prime.
    const k = BigInt(remaining)
    for (let i = Math.max(next, lowerBound(Number(B / D + 1n))); i < primes.length; i++) {
      tick()
      const p = BigInt(primes[i])
      if (p * D >= 3n * A * k || A * p ** k > limit) break
      if (B % p === 0n) continue
      let a = A,
        b = B
      const room = limit / p ** (k - 1n)
      for (let e = 1; a * p <= room; e++) {
        tick()
        a *= p
        b = b * p + B
        if (3n * a <= b) break
        // Final B must be coprime to 3 and all primes dividing n.
        if (b % 3n === 0n || path.some(([q]) => b % BigInt(q) === 0n)) continue
        path.push([Number(p), e])
        visit(a, b, i + 1, remaining - 1)
        path.pop()
        if (result.value) return
      }
    }
  }
  try {
    // n>1 is odd. The primorial is a lower bound for each distinct count.
    for (
      let k = 1, product = 3n;
      product <= limit && !result.value;
      k++, product *= BigInt(primes[k])
    )
      visit(1n, 2n, 1, k)
  } catch (e) {
    if (e !== exhausted) throw e
    result.status = 'budget'
  }
  result.family.sort((a, b) => a.length - b.length || a.localeCompare(b))
  return result
}
export function verifyExperiment(r: Result, remaining = maxWork) {
  try {
    return isDeepStrictEqual(experiment(r.request, remaining), r)
  } catch {
    return false
  }
}
