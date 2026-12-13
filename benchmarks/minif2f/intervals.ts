import assert from 'node:assert/strict'

// Invert the binomial upper tail at k. Only small, finite development panels
// are supported. Each coefficient below is exact as an integer in this range.
function lower(k: number, n: number, tail: number) {
  if (!k) return 0
  let a = 0,
    b = 1
  for (let step = 0; step < 64; step++) {
    const p = (a + b) / 2
    let sum = 0,
      coefficient = 1
    for (let i = 0; i <= n; i++) {
      if (i >= k) sum += coefficient * p ** i * (1 - p) ** (n - i)
      coefficient = (coefficient * (n - i)) / (i + 1)
    }
    if (sum < tail) a = p
    else b = p
  }
  return (a + b) / 2
}

function interval(k: number, n: number, alpha: number) {
  return [lower(k, n, alpha / 2), 1 - lower(n - k, n, alpha / 2)] as const
}

// A model-based sensitivity check for a hypothetical sample of independent,
// exchangeable families. The stratified development set is a fixed benchmark.
export function uncertainty(stats: { offered: number; handoffOnly: number; retryOnly: number }) {
  const { offered: n, handoffOnly: h, retryOnly: r } = stats
  assert(
    [n, h, r].every((x) => Number.isSafeInteger(x) && x >= 0) && n >= 1 && n <= 48 && h + r <= n,
  )
  // Each exclusive win count has a binomial marginal. Simultaneous coverage
  // is at least 95% by the union bound even though the counts are dependent.
  const [hl, hu] = interval(h, n, 0.025)
  const [rl, ru] = interval(r, n, 0.025)
  return {
    conservativeGain95: [hl - ru, hu - rl],
    handoffShareOfDiscordances95: h + r ? interval(h, h + r, 0.05) : null,
  }
}

// Give unresolved families the full range of possible signs. This is a
// missing-outcome sensitivity bound for the offered set, not a sampling interval.
export function missingRange(
  offered: number,
  c: { offered: number; retryOnly: number; handoffOnly: number },
) {
  assert(Number.isSafeInteger(offered) && offered > 0 && offered >= c.offered)
  assert(
    [c.offered, c.retryOnly, c.handoffOnly].every((x) => Number.isSafeInteger(x) && x >= 0) &&
      c.retryOnly + c.handoffOnly <= c.offered,
  )
  const missing = offered - c.offered
  const net = c.handoffOnly - c.retryOnly
  return [(net - missing) / offered, (net + missing) / offered]
}
