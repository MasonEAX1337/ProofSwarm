// A single primary comparison, two planned looks and nonbinding futility.
// Outcomes are per offered family, never per call, checker receipt or tactic.
import assert from 'node:assert/strict'
import type { Outcome } from './evidence.ts'
export const policies = ['stay', 'relay', 'escalate'] as const
export type Policy = (typeof policies)[number]
export type Row = {
  target: string
  band: 'early' | 'late'
  probe: Outcome
  repairs: Record<Policy, Outcome> | null
}
export const design = {
  looks: { 40: 0.01, 96: 0.04 } as Readonly<Record<number, number>>,
  upperTail: 0.025,
  minimum: 0.1,
  final: 96,
  viability: 16,
  futility: 64,
  favorable: { win: 0.2, loss: 0.05 },
  minConditionalPower: 0.1,
} as const
export function solved(r: Row, p: Policy) {
  assert.equal(r.probe === 'rejected', r.repairs !== null)
  return (r.repairs?.[p] ?? r.probe) === 'verified'
}
export function contrast(rows: Row[], a: Policy, b: Policy) {
  const wins = rows.filter((r) => solved(r, a) && !solved(r, b))
  const losses = rows.filter((r) => !solved(r, a) && solved(r, b))
  const cleanWins = wins.filter((r) => r.repairs?.[b] === 'rejected').length
  const cleanLosses = losses.filter((r) => r.repairs?.[a] === 'rejected').length
  const net = wins.length - losses.length
  return {
    wins: wins.length,
    losses: losses.length,
    cleanWins,
    cleanLosses,
    net,
    gain: rows.length ? net / rows.length : null,
  }
}
export function describe(rows: Row[]) {
  const count = (p: Policy) => rows.filter((r) => solved(r, p)).length
  return {
    n: rows.length,
    direct: rows.filter((r) => r.probe === 'verified').length,
    triggers: rows.filter((r) => r.probe === 'rejected').length,
    stay: count('stay'),
    relay: count('relay'),
    escalate: count('escalate'),
    primary: contrast(rows, 'escalate', 'stay'),
    effort: contrast(rows, 'escalate', 'relay'),
    switch: contrast(rows, 'relay', 'stay'),
  }
}
// In this range the recurrence is stable. Upper limits describe exclusive
// gains (a ceiling on net benefit), conditional on a binomial sampling model.
function cdf(k: number, n: number, p: number) {
  let sum = 0,
    coefficient = 1
  for (let i = 0; i <= k; i++) {
    sum += coefficient * p ** i * (1 - p) ** (n - i)
    coefficient = (coefficient * (n - i)) / (i + 1)
  }
  return sum
}
export function exact(w: number, l: number) {
  assert([w, l].every((x) => Number.isSafeInteger(x) && x >= 0) && w + l <= design.final)
  return Math.min(1, 2 * cdf(Math.min(w, l), w + l, 0.5))
}
export function upper(w: number, n: number) {
  assert(
    Number.isSafeInteger(w) &&
      Number.isSafeInteger(n) &&
      n > 0 &&
      w >= 0 &&
      w <= n &&
      n <= design.final,
  )
  if (w === n) return 1
  let a = 0,
    b = 1
  for (let j = 0; j < 60; j++) {
    const p = (a + b) / 2
    if (cdf(w, n, p) > design.upperTail) a = p
    else b = p
  }
  return (a + b) / 2
}
// Probability of reaching a positive decision under one deliberately favorable
// scenario. This is a spending rule, never an observed probability of success.
export function chance(w: number, l: number) {
  const { win, loss } = design.favorable
  const n = design.final - design.futility
  const dist = Array.from({ length: n + 1 }, () => Array<number>(n + 1).fill(0))
  dist[0][0] = 1
  for (let i = 0; i < n; i++)
    for (let a = i; a >= 0; a--)
      for (let b = i - a; b >= 0; b--) {
        const mass = dist[a][b]
        dist[a + 1][b] += win * mass
        dist[a][b + 1] += loss * mass
        dist[a][b] *= 1 - win - loss
      }
  let total = 0
  for (let a = 0; a <= n; a++)
    for (let b = 0; b <= n - a; b++) {
      if (
        (w + a - l - b) / design.final >= design.minimum &&
        exact(w + a, l + b) <= design.looks[design.final]
      )
        total += dist[a][b]
    }
  return total
}
export function decision(rows: Row[]) {
  const n = rows.length
  assert(n > 0 && n <= design.final && new Set(rows.map((r) => r.target)).size === n)
  const { triggers, primary: p } = describe(rows)
  const alpha = design.looks[n]
  const power = n === design.futility ? chance(p.wins, p.losses) : null
  const test = alpha
    ? { n, alpha, p: exact(p.wins, p.losses), exclusiveUpper: upper(p.wins, n) }
    : null
  const verdicts = rows.filter(
    (r) => r.repairs && ['verified', 'rejected'].includes(r.repairs.escalate),
  ).length
  let stop: 'low_yield' | 'futility' | 'boundary' | 'small_ceiling' | 'complete' | null = null
  if (n === design.viability && (triggers < 4 || verdicts < 4)) stop = 'low_yield'
  else if (test && test.p <= alpha) stop = 'boundary'
  else if (test && test.exclusiveUpper < design.minimum) stop = 'small_ceiling'
  else if (power !== null && power < design.minConditionalPower) stop = 'futility'
  else if (n === design.final) stop = 'complete'
  return { stop, test, power }
}
