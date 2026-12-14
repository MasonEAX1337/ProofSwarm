// Submission reliability and the value of extra reasoning are separate paired
// questions. Only one confirmatory comparison per question is permitted.
import assert from 'node:assert/strict'
import type { SubmissionIssue } from '../../server/proofs.ts'
import type { Outcome } from './evidence.ts'
import { exact } from './escalation-evidence.ts'
import type { Effort } from './threads.ts'

export const rules = {
  offers: 120,
  checkpoint: 40,
  control: 80,
  extendNet: 3,
  minVerdicts: 32,
  maxPairs: 60,
  minPairs: 24,
  futilityAt: 40,
  alphaFirst: 0.002,
  alphaLast: 0.008,
  alphaThird: 0.04,
  minimumRepairGain: 0.15,
  minimumOverall: 0.05,
  reasoningRatio: 1.25,
  conditionalCutoff: 0.1,
  favorable: { win: 0.2, loss: 0.05 },
} as const
export type Result = { status: Outcome; issue: SubmissionIssue | null }
export type Case = {
  target: string
  band: 'early' | 'late'
  original: Result | null
  first: Result
  second: Result | null
  third: Record<Effort, Result> | null
}
export const verdict = (x: Result) => x.status === 'verified' || x.status === 'rejected'
export const verified = (x: Result | null) => x?.status === 'verified'
export const pair = (r: Case) => r.third !== null
export const policies = ['continue', 'medium', 'xhigh'] as const
export type Policy = (typeof policies)[number]
export function solved(r: Case, k: Policy) {
  return (
    verified(r.first) ||
    verified(r.second) ||
    (k !== 'continue' && r.third !== null && verified(r.third[k]))
  )
}
function counts(pairs: [boolean, boolean][]) {
  const n = pairs.length
  const a = pairs.filter(([x, y]) => x && !y).length,
    b = pairs.filter(([x, y]) => !x && y).length
  return { n, wins: a, losses: b, net: a - b, gain: n ? (a - b) / n : null }
}
function analyzeFormat(sub: Case[], alpha: number | null) {
  const matched = counts(sub.map((r) => [verdict(r.first), verdict(r.original!)]))
  const revised = sub.filter((r) => verdict(r.first)).length,
    original = sub.filter((r) => verdict(r.original!)).length
  const p = alpha !== null ? exact(matched.wins, matched.losses) : null
  return {
    ...matched,
    revised,
    original,
    p,
    alpha,
    improved: p !== null && alpha !== null && p <= alpha && matched.net > 0,
  }
}
export function needControl(prior: Case[]) {
  if (prior.length < rules.checkpoint) return true
  if (prior.length >= rules.control) return false
  const first = analyzeFormat(prior.slice(0, rules.checkpoint), rules.alphaFirst)
  return first.net >= rules.extendNet && !first.improved
}
export function formats(rows: Case[]) {
  const all = rows.filter((r) => r.original !== null)
  const n = all.length
  const first = analyzeFormat(
    all.slice(0, rules.checkpoint),
    n >= rules.checkpoint ? rules.alphaFirst : null,
  )
  const combined =
    n <= rules.checkpoint ? first : analyzeFormat(all, n === rules.control ? rules.alphaLast : null)
  return { ...combined, first }
}
export function summary(rows: Case[]) {
  const pairs = rows.filter(pair)
  const clean = pairs.filter((r) => verdict(r.third!.medium) && verdict(r.third!.xhigh))
  const compare = (a: Case[]) =>
    counts(a.map((r) => [verified(r.third!.xhigh), verified(r.third!.medium)]))
  const count = (k: Policy) => rows.filter((r) => solved(r, k)).length
  return {
    offered: rows.length,
    firstVerdicts: rows.filter((r) => verdict(r.first)).length,
    direct: rows.filter((r) => verified(r.first)).length,
    second: rows.filter((r) => r.second !== null).length,
    continued: count('continue'),
    medium: count('medium'),
    xhigh: count('xhigh'),
    headToHead: compare(pairs),
    clean: compare(clean),
  }
}
// Under a favorable scenario, enumerate all ways to get through the remaining
// pairs (at most 20). The rule intentionally ignores extra consistency and cost gates.
export function chance(w: number, l: number, remaining: number) {
  assert(
    Number.isInteger(w) && Number.isInteger(l) && w >= 0 && l >= 0 && w + l <= rules.futilityAt,
  )
  const { win, loss } = rules.favorable
  assert(Number.isSafeInteger(remaining) && remaining >= 0)
  // Take the most favorable attainable final sample size. The offer
  // cap can bind before the full 60 pairs are collected.
  let best = 0
  for (let n = 0; n <= Math.min(remaining, rules.maxPairs - rules.futilityAt); n++) {
    let result = 0,
      choose = 1
    for (let a = 0; a <= n; a++) {
      let other = 1
      for (let b = 0; b <= n - a; b++) {
        if (
          (w + a - l - b) / (rules.futilityAt + n) >= rules.minimumRepairGain &&
          exact(w + a, l + b) <= rules.alphaThird
        )
          result += choose * other * win ** a * loss ** b * (1 - win - loss) ** (n - a - b)
        other *= (n - a - b) / (b + 1)
      }
      choose *= (n - a) / (a + 1)
    }
    best = Math.max(best, result)
  }
  return best
}
export type Stop = 'poor_format' | 'few_pairs' | 'no_gain' | 'futility' | 'complete' | 'reserve'
// No efficacy looks at the third-stage results before the last planned pair.
// The final sample size may also depend on shared prefixes and the offer cap.
export function decision(rows: Case[]): { stop: Stop | null; chance: number | null } {
  const n = rows.length,
    last = rows[n - 1]
  assert(n > 0 && n <= rules.offers && new Set(rows.map((r) => r.target)).size === n)
  assert.equal(!!last.original, needControl(rows.slice(0, -1)))
  assert.equal(last.first.status === 'rejected', !!last.second)
  assert.equal(last.second?.status === 'rejected', pair(last))
  const { headToHead: h } = summary(rows)
  assert(h.n <= rules.maxPairs)
  const power =
    h.n === rules.futilityAt && pair(last) ? chance(h.wins, h.losses, rules.offers - n) : null
  let stop: Stop | null = null
  if (n === rules.checkpoint && formats(rows).revised < rules.minVerdicts) stop = 'poor_format'
  else if (n === rules.checkpoint && h.n < 4) stop = 'few_pairs'
  else if (
    n >= rules.checkpoint &&
    h.n >= rules.minPairs &&
    (n === rules.checkpoint || (pair(last) && h.n === rules.minPairs)) &&
    !h.wins
  )
    stop = 'no_gain'
  else if (h.n === rules.maxPairs || n === rules.offers)
    stop = h.n >= rules.minPairs ? 'complete' : 'few_pairs'
  else if (power !== null && power < rules.conditionalCutoff) stop = 'futility'
  return { stop, chance: power }
}
export function conclude(rows: Case[], stop: Stop, reasoningRatio: number | null) {
  const all = summary(rows)
  const early = summary(rows.filter((r) => r.band === 'early')),
    late = summary(rows.filter((r) => r.band === 'late'))
  const h = all.headToHead
  const p = stop === 'complete' ? exact(h.wins, h.losses) : null
  const signal =
    p !== null &&
    p <= rules.alphaThird &&
    (h.gain ?? 0) >= rules.minimumRepairGain &&
    h.net >= rules.minimumOverall * rows.length &&
    all.clean.net > 0 &&
    early.headToHead.net >= 0 &&
    late.headToHead.net >= 0 &&
    reasoningRatio !== null &&
    reasoningRatio >= rules.reasoningRatio
  return { stop, format: formats(rows), all, early, late, p, signal, reasoningRatio }
}
