// Independent cross-check for the completed hyperperfect range. Traverse
// prefixes once rather than fixing the final number of distinct primes.
import assert from 'node:assert/strict'
export function crossCheck(limit: bigint) {
  assert(limit >= 1n && limit <= 10n ** 18n)
  let visited = 0
  const hits = new Set<string>()
  function prime(p: bigint) {
    if (p < 2n || p % 2n === 0n) return false
    for (let i = 3n; i * i <= p; i += 2n) if (p % i === 0n) return false
    return true
  }
  const composite = new Uint8Array(2_000_001)
  const primes: bigint[] = []
  for (let p = 3; p < composite.length; p += 2)
    if (!composite[p]) {
      primes.push(BigInt(p))
      for (let j = p * p; j < composite.length; j += 2 * p) composite[j] = 1
    }
  function walk(n: bigint, s: bigint, index: number) {
    if (++visited > 300_000_000) throw Error('control exhausted')
    const room = limit / n
    const a = 3n * n,
      b = 2n * s
    if (a <= b) return
    // Handle the largest prime to exponent one algebraically.
    const last = (b - 1n) / (a - b)
    if (
      last > (primes[index - 1] ?? 2n) &&
      last <= room &&
      b * (last + 1n) === a * last + 1n &&
      prime(last)
    )
      hits.add(String(n * last))
    for (let j = index; j < primes.length; j++) {
      const p = primes[j]
      if (p * p > room) break
      // At most k prime factors with multiplicity can still fit. Compare the
      // exact geometric upper bound without the main solver's linear estimate.
      let top = p * p,
        bottom = (p - 1n) ** 2n
      while (top * p <= room) {
        top *= p
        bottom *= p - 1n
      }
      if (b * top <= a * bottom) break
      let power = p,
        sum = p + 1n
      while (power <= room) {
        const product = n * power,
          sigma = s * sum
        if (power > p && 2n * sigma === 3n * product + 1n) hits.add(String(product))
        if (2n * sigma >= 3n * product) break
        if (product * p < limit && sigma % 3n !== 0n) walk(product, sigma, j + 1)
        power *= p
        sum += power
      }
    }
  }
  walk(1n, 1n, 0)
  return { visited, hits: [...hits].sort((a, b) => a.length - b.length || a.localeCompare(b)) }
}
