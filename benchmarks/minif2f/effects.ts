// One paired observation per family, including ties at either effort.
// The analysis never treats policies sharing an initial call as replicates.
import assert from 'node:assert/strict'
import type { Outcome } from './evidence.ts'
import type { Effort } from './threads.ts'
export const strategies = ['stay', 'relay', 'blind'] as const
export type Strategy = (typeof strategies)[number]
export type Level = { probe: Outcome; repairs: Record<Strategy, Outcome> | null }
export type Result = { target: string; source: string } & Record<Effort, Level>
export function scores(l: Level) {
  assert.equal(l.probe === 'rejected', l.repairs !== null)
  const won = (s: Strategy) => Number((l.repairs?.[s] ?? l.probe) === 'verified')
  return { stay: won('stay'), relay: won('relay'), blind: won('blind') }
}
export function differences(r: Result) {
  const m = scores(r.medium),
    x = scores(r.xhigh)
  return {
    switch: x.relay - x.stay + m.relay - m.stay,
    feedback: x.relay - x.blind + m.relay - m.blind,
    budget: x.stay + x.relay + x.blind - m.stay - m.relay - m.blind,
    switchScaling: x.relay - x.stay - (m.relay - m.stay),
    feedbackScaling: x.relay - x.blind - (m.relay - m.blind),
  }
}
const divisor = { switch: 2, feedback: 2, budget: 3, switchScaling: 1, feedbackScaling: 1 }
export function signFlip(values: number[]) {
  // Under independent conditionally fair signs given magnitudes, enumerate
  // the distribution of the signed sum, with absolute values as fixed weights.
  assert(values.length <= 32 && values.every((v) => Number.isInteger(v) && Math.abs(v) <= 3))
  const observed = Math.abs(values.reduce((a, b) => a + b, 0))
  let ways = new Map([[0, 1]])
  for (const d of values) {
    const next = new Map<number, number>()
    for (const [s, n] of ways) for (const k of [s + d, s - d]) next.set(k, n + (next.get(k) ?? 0))
    ways = next
  }
  return (
    [...ways.entries()].reduce((n, [s, k]) => n + (Math.abs(s) >= observed ? k : 0), 0) /
    2 ** values.length
  )
}
export function contrasts(rows: Result[]) {
  assert(rows.length && new Set(rows.map((r) => r.target)).size === rows.length)
  const tests = (Object.keys(divisor) as (keyof typeof divisor)[]).map((name) => {
    const v = rows.map((r) => differences(r)[name])
    const gain = v.reduce((s, x) => s + x, 0) / (divisor[name] * rows.length)
    return {
      name,
      gain,
      positive: v.filter((x) => x > 0).length,
      negative: v.filter((x) => x < 0).length,
      raw: signFlip(v),
      holm: 1,
    }
  })
  let previous = 0
  for (const [i, t] of [...tests].sort((a, b) => a.raw - b.raw).entries()) {
    t.holm = previous = Math.max(previous, Math.min(1, t.raw * (tests.length - i)))
  }
  return tests
}
export function summary(rows: Result[], effort: Effort) {
  const levels = rows.map((r) => r[effort])
  const triggers = levels.filter((l) => l.repairs)
  const count = (s: Strategy) => levels.filter((l) => scores(l)[s]).length
  const only = (a: Strategy, b: Strategy) =>
    levels.filter((l) => scores(l)[a] && !scores(l)[b]).length
  return {
    direct: levels.filter((l) => l.probe === 'verified').length,
    triggered: triggers.length,
    stay: count('stay'),
    relay: count('relay'),
    blind: count('blind'),
    relayOverStay: only('relay', 'stay'),
    stayOverRelay: only('stay', 'relay'),
    relayOverBlind: only('relay', 'blind'),
    blindOverRelay: only('blind', 'relay'),
  }
}
