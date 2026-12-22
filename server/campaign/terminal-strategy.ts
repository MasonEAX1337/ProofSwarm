import assert from 'node:assert/strict'

// Suffix of two increasing primes above 3, both with exponent 1.
// With a = 3A-B and b = B the original equation is
// (ay-b)q = b(y+1)-1. Thus (ay-b)(aq-b) = b²+a(b-1).
// y is 1 mod 6 since 3 cannot divide the product of the divisor sums.
type Tick = () => void
// Return false to stop immediately on a validated witness.
type Accept = (y: bigint) => void | boolean
export type Filter = 'residue' | 'pairs'
export function scan(
  method: Filter,
  a: bigint,
  b: bigint,
  lo: bigint,
  hi: bigint,
  tick: Tick,
  accept: Accept,
) {
  assert(a > 0n && b > 0n && a * lo > b)
  tick()
  const first = lo + ((7n - (lo % 6n)) % 6n)
  if (method === 'residue') {
    for (let y = first; y <= hi; y += 6n) {
      tick()
      const n = b * (y + 1n) - 1n,
        d = a * y - b
      if (n % d === 0n && n / d > y && accept(y) === false) return
    }
    return
  }
  // Visit the possible smaller divisors in order, without factoring
  // the whole product. Verify the second congruence even if gcd(a,b)>1.
  const product = b * b + a * (b - 1n)
  for (let y = first, d = a * first - b; y <= hi; y += 6n, d += 6n * a) {
    tick()
    if (d * d >= product) break
    if (product % d === 0n && (product / d + b) % a === 0n && accept(y) === false) return
  }
}
export function strategyRecord() {
  return {
    selected: 'direct' as 'direct' | Filter,
    at: 0,
    directSteps: 0,
    residueSteps: 0,
    pairSteps: 0,
    compared: 0,
    windows: 0,
    covered: [] as number[],
  }
}
export type Strategy = ReturnType<typeof strategyRecord>

// Sample once per request, then reuse the decision only on wide, compatible
// intervals. Charge the three probes AND the scan, including the prefix.
// Timings are offline measurements and never affect ledger reconstruction.
export function select(
  s: Strategy,
  a: bigint,
  b: bigint,
  lo: bigint,
  hi: bigint,
  spent: number,
  tick: Tick,
) {
  const sample = 24
  if (hi - lo + 1n < BigInt(4 * sample)) return 'direct'
  if (!s.compared) {
    s.at = spent
    const end = lo + BigInt(sample - 1)
    const direct: bigint[] = []
    for (let y = lo; y <= end; y++) {
      tick()
      s.directSteps++
      if (y % 6n !== 1n) continue
      const d = a * y - b,
        n = b * (y + 1n) - 1n
      if (n % d === 0n && n / d > y) direct.push(y)
    }
    for (const method of ['residue', 'pairs'] as const) {
      const matches: bigint[] = []
      const key = method === 'pairs' ? 'pairSteps' : 'residueSteps'
      scan(
        method,
        a,
        b,
        lo,
        end,
        () => {
          tick()
          s[key]++
        },
        (p) => {
          matches.push(p)
        },
      )
      assert.deepEqual(matches, direct, 'Terminal strategies disagree')
    }
    s.compared = sample
    const cost = Math.min(s.residueSteps, s.pairSteps)
    // A conservative four-sample horizon must also pay for calibration.
    if (4 * (s.directSteps - cost) > s.directSteps + s.pairSteps + s.residueSteps)
      s.selected = s.pairSteps < s.residueSteps ? 'pairs' : 'residue'
  }
  if (s.selected !== 'direct') s.windows++
  return s.selected
}
