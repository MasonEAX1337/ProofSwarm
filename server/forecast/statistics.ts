// Each target gets one vote within its family. Repeating a run cannot multiply its weight.
type Unit = { family: string; target?: string }
export type Interval = [number, number]
export const seed = 0x517cc1b7

export function group<T>(rows: T[], key: (r: T) => string) {
  const result = new Map<string, T[]>()
  for (const r of rows) {
    const k = key(r)
    const group = result.get(k)
    if (group) group.push(r)
    else result.set(k, [r])
  }
  return result
}

function weighted<T extends Unit>(rows: T[]) {
  return [...group(rows, (r) => r.family).values()].flatMap((family) => {
    const targets = group(family, (r) => r.target ?? r.family)
    return [...targets.values()].flatMap((repeats) =>
      repeats.map((row) => ({ row, weight: 1 / (targets.size * repeats.length) })),
    )
  })
}
function average(xs: number[]) {
  return xs.reduce((x, y) => x + y, 0) / xs.length
}

export function familyValues<T extends Unit>(rows: T[], score: (r: T) => number) {
  return [...group(rows, (r) => r.family).values()].map((family) => {
    const targets = group(family, (r) => r.target ?? r.family)
    return average([...targets.values()].map((repeats) => average(repeats.map(score))))
  })
}
export function mean<T extends Unit>(rows: T[], score: (r: T) => number) {
  return rows.length ? average(familyValues(rows, score)) : null
}

// Empirical inverse CDF, taking the midpoint when exactly half the weight falls below a gap.
export function quantile<T extends Unit>(rows: T[], value: (r: T) => number, q: 0.5 | 0.9) {
  const values = weighted(rows)
    .map(({ row, weight }) => ({ x: value(row), weight }))
    .sort((a, b) => a.x - b.x)
  let remaining = q * new Set(rows.map((r) => r.family)).size
  for (const [i, v] of values.entries()) {
    remaining -= v.weight
    if (remaining <= 1e-10) {
      if (q === 0.5 && Math.abs(remaining) < 1e-10 && values[i + 1])
        return (v.x + values[i + 1].x) / 2
      return v.x
    }
  }
  return null
}

// Distribution-free bound for independent family rates in [0,1], including all-zero samples.
export function rateInterval(rate: number | null, groups: number): Interval | null {
  if (rate === null || !groups) return null
  const radius = Math.sqrt(Math.log(40) / (2 * groups))
  return [Math.max(0, rate - radius), Math.min(1, rate + radius)]
}

// Paired bootstrap of entire families or campaigns. Do not claim precision from a point mass.
export function pairedInterval(deltas: number[], weights?: number[]): Interval | null {
  if (new Set(deltas).size < 2) return null
  let state = seed
  const n = deltas.length
  const samples: number[] = []
  for (let k = 0; k < 2000; k++) {
    let sum = 0,
      total = 0
    for (let i = 0; i < n; i++) {
      state ^= state << 13
      state ^= state >>> 17
      state ^= state << 5
      const j = Math.floor(((state >>> 0) / 2 ** 32) * n)
      const w = weights?.[j] ?? 1
      sum += deltas[j] * w
      total += w
    }
    samples.push(sum / total)
  }
  samples.sort((a, b) => a - b)
  return [samples[49], samples[1949]]
}

// Fixed ridge penalty, unpenalized intercept. Fit transforms solely on this development fold.
// Return null outside the fitted feature ranges instead of extrapolating.
export function logistic<T extends Unit & { solved: boolean | null }>(
  rows: T[],
  features: (r: T) => number[],
) {
  const cases = weighted(rows)
  const total = new Set(rows.map((r) => r.family)).size
  const columns = features(rows[0]).map((_, j) => {
    let min = Infinity,
      max = -Infinity,
      center = 0,
      variance = 0
    for (const { row, weight } of cases) {
      const x = features(row)[j]
      min = Math.min(min, x)
      max = Math.max(max, x)
      center += (x * weight) / total
    }
    for (const { row, weight } of cases)
      variance += ((features(row)[j] - center) ** 2 * weight) / total
    return { min, max, center, scale: min === max ? 1 : Math.sqrt(variance) }
  })
  const transform = (xs: number[]) => [
    1,
    ...xs.map((x, j) => (x - columns[j].center) / columns[j].scale),
  ]
  const training = cases.map(({ row, weight }) => ({
    x: transform(features(row)),
    y: Number(row.solved),
    w: weight / total,
  }))
  const beta = Array<number>(columns.length + 1).fill(0)
  const predict = (x: number[]) => 1 / (1 + Math.exp(-x.reduce((s, v, j) => s + v * beta[j], 0)))
  // The Hessian norm is bounded by one quarter the standardized design trace plus ridge.
  const step = 1 / (beta.length / 4 + 0.01)
  for (let i = 0; i < 300; i++) {
    const grad = beta.map((b, j) => (j ? b * 0.01 : 0))
    for (const { x, y, w } of training) {
      const error = (predict(x) - y) * w
      for (let j = 0; j < grad.length; j++) grad[j] += error * x[j]
    }
    for (let j = 0; j < beta.length; j++) beta[j] -= step * grad[j]
  }
  return (xs: number[]) => {
    if (
      xs.length !== columns.length ||
      columns.some(({ min, max }, j) => xs[j] < min || xs[j] > max)
    )
      return null
    const p = predict(transform(xs))
    return Number.isFinite(p) ? p : null
  }
}
