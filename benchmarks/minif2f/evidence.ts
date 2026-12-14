import assert from 'node:assert/strict'

export const boundary: Readonly<Record<number, number>> = Object.freeze({
  7: 0,
  10: 1,
  14: 2,
  17: 3,
  20: 4,
  23: 5,
  26: 6,
})
const looks = Object.keys(boundary).map(Number)
export type Outcome =
  | 'verified'
  | 'rejected'
  | 'invalid'
  | 'expired'
  | 'memory'
  | 'output_limit'
  | 'declaration_limit'
  | 'checker_unknown'
export type Row = {
  target: string
  stratum: string
  probe: Outcome
  retry: Outcome | null
  handoff: Outcome | null
}

// Sum probability at the first crossing. Only surviving paths reach the next look.
export function pathProbability(p: number, until = 26) {
  assert(p >= 0 && p <= 1 && Number.isInteger(until) && until >= 0 && until <= 26)
  let mass = [1],
    stopped = 0
  for (let d = 1; d <= until; d++) {
    const next = Array<number>(d + 1).fill(0)
    for (const [w, v] of mass.entries()) {
      next[w] += v * (1 - p)
      next[w + 1] += v * p
    }
    if (d in boundary)
      for (let w = 0; w <= d; w++) {
        if (Math.min(w, d - w) <= boundary[d]) {
          stopped += next[w]
          next[w] = 0
        }
      }
    mass = next
  }
  return stopped
}
export function results(rows: Row[]) {
  const screened = rows.length
  const count = (predicate: (row: Row) => boolean) => rows.filter(predicate).length
  const triggered = count((x) => x.probe === 'rejected')
  const direct = count((x) => x.probe === 'verified')
  const invalid = count((x) => x.probe === 'invalid')
  const expired = count((x) => x.probe === 'expired')
  const memory = count((x) => x.probe === 'memory')
  const handoffOnly = count((x) => x.handoff === 'verified' && x.retry !== 'verified')
  const retryOnly = count((x) => x.retry === 'verified' && x.handoff !== 'verified')
  const bothRecover = count((x) => x.retry === 'verified' && x.handoff === 'verified')
  const net = handoffOnly - retryOnly
  const differences = handoffOnly + retryOnly
  const sensitivity = (key: 'retry' | 'handoff') =>
    rows.filter(
      (x) => x[key] === 'verified' && x[key === 'retry' ? 'handoff' : 'retry'] === 'rejected',
    )
  const cleanHandoff = sensitivity('handoff'),
    cleanRetry = sensitivity('retry')
  return {
    screened,
    triggered,
    direct,
    invalid,
    expired,
    ...(memory ? { memory } : {}),
    handoffOnly,
    retryOnly,
    differences,
    bothRecover,
    neitherRecovers: triggered - differences - bothRecover,
    handoffSolved: direct + bothRecover + handoffOnly,
    retrySolved: direct + bothRecover + retryOnly,
    net,
    observedGain: screened ? net / screened : null,
    conditionalGain: triggered ? net / triggered : null,
    cleanHandoff: cleanHandoff.length,
    cleanRetry: cleanRetry.length,
    handoffGroups: new Set(cleanHandoff.map((x) => x.stratum)).size,
    retryGroups: new Set(cleanRetry.map((x) => x.stratum)).size,
  }
}
export function decide(rows: Row[], size: number) {
  const s = results(rows)
  const d = s.differences
  if (d in boundary && Math.min(s.handoffOnly, s.retryOnly) <= boundary[d]) {
    const h = s.net > 0
    const guaranteed = h ? s.cleanHandoff : s.cleanRetry
    const groups = h ? s.handoffGroups : s.retryGroups
    // Reassign every exclusive win over a format/timeout miss to the other side.
    if (d - guaranteed > boundary[d] || groups < 2 || 2 * guaranteed - d < 0.05 * s.screened)
      return 'fragile'
    return h ? 'handoff' : 'retry'
  }
  if (s.screened >= 24 && (s.triggered < 3 || d === 0)) return 'low_yield'
  if (size === s.screened) return 'exhausted'
  const remaining = size - s.screened
  const reachable = looks.some(
    (k) => k > d && k <= d + remaining && Math.min(s.handoffOnly, s.retryOnly) <= boundary[k],
  )
  return reachable ? null : 'unreachable'
}
