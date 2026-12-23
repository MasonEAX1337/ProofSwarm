// Search expressions 3^a p1^e1 ... pk^ek, 3 < p1 < ... < pk.
// All pruning is necessary for 2 sigma(n) = 3n+1. A result is advisory.
import assert from 'node:assert/strict'
import { z } from 'zod'
import { scan, select, strategyRecord, type Strategy, type Filter } from './terminal-strategy.ts'
const exponent = z.int().min(0).max(32)
export const shape = z
  .strictObject({
    kind: z.literal('shape'),
    three: z.tuple([exponent, exponent]),
    powers: z.array(z.int().min(1).max(12)).min(1).max(7),
    width: z.int().min(1).max(1_000_000),
    offset: z.int().min(0).max(100_000_000).optional(),
    steps: z.int().min(1).max(30_000_000),
  })
  .refine((q) => q.three[0] <= q.three[1])
type Shape = z.infer<typeof shape>
type Hit = { n: string; properSum: string; factors: [string, number][] }
type Finding = {
  status: 'excluded' | 'window' | 'budget' | 'no_witness' | 'candidate'
  steps: number
  excluded: Record<number, number>
  truncated: number
  closures: number
  family: string[]
  candidate?: Hit
  strategy?: Strategy
}

// Project the exact equation onto pairs (n, sigma(n)) mod m. Allow all
// residue combinations, even impossible prime orderings. Empty intersection
// is necessary evidence against the shape. A surviving state proves nothing.
function obstruction(a: number, powers: number[], tick: () => void) {
  for (const m of [3, 8, 9, 5, 7, 16]) {
    let n = 1,
      s = 1
    for (let i = 0; i < a; i++) {
      n = (n * 3) % m
      s = (s * 3 + 1) % m
    }
    let states = new Set([n * m + s])
    for (const e of powers) {
      const next = new Set<number>()
      for (let p = 0; p < m; p++) {
        if ((m % 2 === 0 && p % 2 === 0) || (m % 3 === 0 && p % 3 === 0)) continue
        let power = 1,
          sum = 1
        for (let i = 0; i < e; i++) {
          power = (power * p) % m
          sum = (sum * p + 1) % m
        }
        for (const v of states) {
          tick()
          next.add(((Math.floor(v / m) * power) % m) * m + (((v % m) * sum) % m))
        }
      }
      states = next
    }
    if (!Array.from(states).some((v) => (2 * (v % m) - 3 * Math.floor(v / m) - 1) % m === 0))
      return m
  }
  return 0
}

// Until there is an equality we may over-enumerate composites. Before
// reporting a hit, certify every base by division and sum actual proper
// divisors by a separate Cartesian enumeration, without the sigma recurrence.
function validate(path: [bigint, number][], n: bigint, tick: () => void): Hit | null {
  for (const [p] of path) {
    for (let i = 2n; i * i <= p; i += i === 2n ? 1n : 2n) {
      tick()
      if (p % i === 0n) return null
    }
  }
  let proper = 0n
  function enumerate(j: number, d: bigint) {
    tick()
    if (j === path.length) {
      if (d !== n) proper += d
      return
    }
    const [p, e] = path[j]
    for (let i = 0; i <= e; i++, d *= p) enumerate(j + 1, d)
  }
  enumerate(0, 1n)
  assert(n > 1n && 2n * proper - 1n === n)
  return { n: String(n), properSum: String(proper), factors: path.map(([p, e]) => [String(p), e]) }
}
type Observe = (factors: [bigint, number][]) => void
// A terminal equality can still contain composite bases. Keep the unfinished
// validation separate from Finding so archived verdicts and scores stay fixed.
export type PendingValidation = {
  request: Shape
  status: 'unverified'
  steps: number
  n: string
  factors: [string, number][]
}
export type OnInterrupted = (row: PendingValidation) => void
export function probe(
  raw: unknown,
  available = 30000000,
  observe?: Observe,
  interrupted?: OnInterrupted,
): Finding {
  return explore(shape.parse(raw), available, false, undefined, undefined, observe, interrupted)
}
export function adaptiveProbe(
  raw: unknown,
  available = 30000000,
  control?: Filter,
  observe?: Observe,
  interrupted?: OnInterrupted,
) {
  return explore(
    shape.parse(raw),
    available,
    false,
    strategyRecord(),
    control,
    observe,
    interrupted,
  )
}
function explore(
  q: Shape,
  available: number,
  complete: boolean,
  strategy?: Strategy,
  control?: Filter,
  observe?: Observe,
  interrupted?: OnInterrupted,
) {
  assert(Number.isSafeInteger(available) && available > 0)
  const cap = Math.min(q.steps, available)
  const r: Finding = {
    ...(strategy ? { strategy } : {}),
    status: 'no_witness',
    steps: 0,
    excluded: {},
    truncated: 0,
    closures: 0,
    family: [],
  }
  const exhausted = Symbol()
  function tick() {
    if (r.steps >= cap) throw exhausted
    r.steps++
  }
  const path: [bigint, number][] = []
  function extend(A: bigint, B: bigint, prev: bigint, i: number) {
    tick()
    const D = 3n * A - B
    const left = q.powers.length - i
    const e = q.powers[i]
    if (left === 1) {
      r.closures++
      // d_{j+1}=p*d_j-B must finish at -1. With e>1 the first
      // residual must lie strictly between 0 and D, so p is forced.
      const p = e === 1 ? (B - 1n) / D : B / D + 1n
      if (p <= prev || p % 2n === 0n || p % 3n === 0n) return
      let d = D
      for (let j = 0; j < e; j++) d = d * p - B
      if (d !== -1n) return
      const n = A * p ** BigInt(e)
      const factors: [bigint, number][] = [...path, [p, e]]
      observe?.(factors)
      let hit: Hit | null
      try {
        hit = validate(factors, n, tick)
      } catch (error) {
        if (error === exhausted)
          interrupted?.({
            request: structuredClone(q),
            status: 'unverified',
            steps: r.steps,
            n: String(n),
            factors: factors.map(([p, e]) => [String(p), e]),
          })
        throw error
      }
      if (!hit) return
      if (path.length === 1 && prev === 3n && e === 1 && p === 3n * A - 2n) r.family.push(hit.n)
      else r.candidate = hit
      return
    }
    // D must remain positive. The remaining ratio is strictly smaller
    // than (p/(p-1))^left, so Bernoulli bounds the possible next prime.
    const lo = prev > B / D ? prev + 1n : B / D + 1n
    const hi = (3n * A * BigInt(left) - 1n) / D
    if (hi < lo) return
    const from = lo + (i === 0 ? BigInt(q.offset ?? 0) : 0n)
    const end = complete ? hi : from + BigInt(q.width) - 1n
    if (from > lo || end < hi) r.truncated++
    function visit(p: bigint) {
      if (p % 2n === 0n || p % 3n === 0n || B % p === 0n) return
      if (p % 3n === 2n && e % 2 === 1) return
      // When a branch could spawn another wide interval, remove composite
      // bases early. Larger bases can safely be over-enumerated.
      if (left > 2 && p < 100000000n) {
        let composite = false
        for (let d = 5n; d * d <= p; d += 2n) {
          tick()
          if (p % d === 0n) {
            composite = true
            break
          }
        }
        if (composite) return
      }
      let a = A,
        b = B
      for (let j = 0; j < e; j++) {
        a *= p
        b = b * p + B
      }
      if (3n * a <= b || b % 3n === 0n || path.some(([prime]) => b % prime === 0n)) return
      path.push([p, e])
      extend(a, b, p, i + 1)
      path.pop()
    }
    const last = hi < end ? hi : end
    if (strategy && left === 2 && e === 1 && q.powers[i + 1] === 1 && last >= from) {
      const method = control ?? select(strategy, D, B, from, last, r.steps, tick)
      if (method !== 'direct') {
        if (control) {
          strategy.selected = control
          strategy.windows++
        }
        scan(method, D, B, from, last, tick, (p) => {
          visit(p)
          return !r.candidate
        })
        return
      }
    }
    for (let p = from; p <= last && !r.candidate; p++) {
      tick()
      visit(p)
    }
  }
  try {
    let viable = 0
    for (let a = q.three[0]; a <= q.three[1] && !r.candidate; a++) {
      const prior = r.truncated
      const m = obstruction(a, q.powers, tick)
      if (m) {
        r.excluded[m] = (r.excluded[m] ?? 0) + 1
        strategy?.covered.push(a)
        continue
      }
      viable++
      const A = 3n ** BigInt(a)
      if (a) path.push([3n, a])
      extend(A, 3n * A - 1n, 3n, 0)
      if (a) path.pop()
      // An exhausted tick throws before this point. A later truncated
      // exponent must never erase or extend earlier completed cases.
      if (!r.candidate && prior === r.truncated && !q.offset) strategy?.covered.push(a)
    }
    r.status = r.candidate
      ? 'candidate'
      : !viable
        ? 'excluded'
        : r.truncated
          ? 'window'
          : 'no_witness'
  } catch (err) {
    if (err !== exhausted) throw err
    r.status = 'budget'
  }
  return r
}

// Generate ordered multiplicative patterns by increasing total exponent.
// Separate 3-free and 3-divisible branches. Split the remaining work over
// untried patterns, returning unused work when a congruence eliminates one.
export function synthesize(depth: number, work: number, interrupted?: OnInterrupted) {
  assert(Number.isInteger(depth) && depth >= 1 && depth <= 6)
  assert(Number.isSafeInteger(work) && work <= 200000000 && work >= 2 * (2 ** depth - 1))
  const patterns: number[][] = []
  function parts(prefix: number[], sum: number) {
    if (sum === 0) {
      patterns.push(prefix)
      return
    }
    for (let i = 1; i <= sum; i++) parts([...prefix, i], sum - i)
  }
  for (let k = 1; k <= depth; k++) parts([], k)
  const tests: { request: Shape; result: Finding }[] = []
  let steps = 0
  for (const powers of patterns)
    for (const three of [
      [0, 0],
      [1, 21],
    ] as [number, number][]) {
      const request: Shape = {
        kind: 'shape',
        three,
        powers,
        width: 128,
        steps: Math.min(
          30000000,
          Math.floor((work - steps) / (2 * patterns.length - tests.length)),
        ),
      }
      const result = probe(request, undefined, undefined, interrupted)
      steps += result.steps
      tests.push({ request, result })
      if (result.candidate) return { steps, tests }
    }
  return { steps, tests }
}

// Partition by total multiplicity. With no non-3 factors,
// 2 sigma(3^a) = 3^(a+1)-1, so that branch is already impossible.
export function byMultiplicity(k: number, budget: number) {
  assert(Number.isInteger(k) && k >= 1 && k <= 7)
  assert(Number.isSafeInteger(budget) && budget >= 1 && budget <= 200000000)
  let steps = 0,
    excluded = 0,
    patterns = 0,
    closures = 0
  const hits: string[] = []
  let status: 'complete' | 'budget' | 'candidate' = 'complete'
  function visit(a: number, powers: number[], room: number) {
    for (let e = 1; e <= room && status === 'complete'; e++) {
      if (steps === budget) {
        status = 'budget'
        break
      }
      const next = [...powers, e]
      const r = explore(
        { kind: 'shape', three: [a, a], powers: next, width: 1, steps: budget - steps },
        budget - steps,
        true,
      )
      steps += r.steps
      patterns++
      closures += r.closures
      hits.push(...r.family)
      assert(!r.truncated)
      if (r.status === 'budget') status = 'budget'
      else if (r.candidate) {
        hits.push(r.candidate.n)
        status = 'candidate'
      } else if (r.status === 'excluded') excluded++
      visit(a, next, room - e)
    }
  }
  for (let a = 0; a < k; a++) visit(a, [], k - a)
  hits.sort((a, b) => a.length - b.length || a.localeCompare(b))
  return { status: status as string, steps, hits, patterns, excluded, closures }
}

// 2 sigma(n) = 3n+1 forces sigma(n) = 2 mod 3. A power of 3
// contributes 1. For each other prime residue, compute the orbit of
// sigma(p^e) under s -> p*s + 1. Repetition closes the infinite sequence.
export function cycles() {
  const rows: number[][] = []
  const seen = new Map<string, number>()
  let state = [1, 1]
  while (!seen.has(state.join(','))) {
    seen.set(state.join(','), rows.length)
    rows.push(state)
    state = state.map((s, i) => ((i + 1) * s + 1) % 3)
  }
  const start = seen.get(state.join(','))!
  return { start, period: rows.length - start, rows }
}
