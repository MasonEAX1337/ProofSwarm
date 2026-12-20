// Independent traversal with at most k further prime factors counted
// with multiplicity. Each contributes at most 1+1/p for the least
// remaining prime p. Do not use shape generation or residue projections.
import assert from 'node:assert/strict'
export function control(K: number, c: number) {
  assert(
    Number.isInteger(K) && K >= 1 && K <= 7 && Number.isSafeInteger(c) && c > 0 && c <= 200000000,
  )
  let steps = 0,
    max = 0n
  const hits: string[] = []
  const exhausted = Symbol()
  function tick() {
    if (steps >= c) throw exhausted
    steps++
  }
  function prime(p: bigint) {
    for (let i = 3n; i * i <= p; i += 2n) {
      tick()
      if (p % i === 0n) return false
    }
    return true
  }
  function walk(a: bigint, s: bigint, last: bigint, k: number) {
    tick()
    const d = 3n * a - 2n * s
    if (d <= 0n || s % 3n === 0n) return
    const q = (2n * s - 1n) / d
    if (q > last && q % 2n === 1n && q * d === 2n * s - 1n && prime(q)) hits.push(String(a * q))
    if (k <= 1) return
    for (let p = last + 2n; ; p += 2n) {
      tick()
      if (p > max) max = p
      if (2n * s * (p + 1n) ** BigInt(k) <= 3n * a * p ** BigInt(k)) break
      if (2n * s * (p + 1n) >= 3n * a * p) continue
      if (k === 2) {
        const den = 3n * a * p - 2n * s * (p + 1n),
          num = 2n * s * (p + 1n) - 1n
        if (
          num % den === 0n &&
          num / den > p &&
          (num / den) % 2n === 1n &&
          prime(p) &&
          prime(num / den)
        )
          hits.push(String(a * p * (num / den)))
        if (2n * s * (1n + p + p * p) === 3n * a * p * p + 1n && prime(p))
          hits.push(String(a * p * p))
        continue
      }
      if ((2n * s) % p === 0n || !prime(p)) continue
      let product = a,
        sum = s
      for (let e = 1; e <= k; e++) {
        product *= p
        sum = sum * p + s
        if (2n * sum === 3n * product + 1n && e > 1) hits.push(String(product))
        if (2n * sum >= 3n * product) break
        if (e < k) walk(product, sum, p, k - e)
      }
    }
  }
  try {
    walk(1n, 1n, 1n, K)
  } catch (e) {
    if (e === exhausted) return { steps, max: String(max), hits, status: 'budget' }
    throw e
  }
  return {
    steps,
    max: String(max),
    hits: hits.sort((a, b) => a.length - b.length || a.localeCompare(b)),
    status: 'complete',
  }
}
