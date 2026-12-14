import assert from 'node:assert/strict'
import {
  difficulty,
  reviewStops,
  shortLimit,
  type Route,
} from '../../server/forecast/difficulty.ts'
import { cost } from './budget-study.ts'
import { verified, verdict, type Result } from './third-evidence.ts'

export const design = {
  offers: 97,
  initial: 40,
  viability: 16,
  firstVerdicts: 10,
  minPairs: 3,
  alpha: 0.05,
  minGroup: 5,
  minRecoveries: 4,
  minimumGap: 0.15,
  minStops: 59,
  planningMargin: 0.1,
  minChance: 0.1,
  shortLimit,
  fixedTokens: 1000000,
  fixedMs: 5400000,
} as const
type Cost = ReturnType<typeof cost>
export type Attempt = Result & { route: Route | null; lines: number | null; cost: Cost }
export type Family = {
  interruption?: 'repair_unavailable'
  target: string
  family: string
  band: 'early' | 'late'
  first: Attempt
  second: Attempt | null
  pair: {
    decision: ReturnType<typeof difficulty>
    control: Attempt | null
    medium: Attempt
    xhigh: Attempt
  } | null
}

export function predict(a: Attempt, b: Attempt) {
  function observed(x: Attempt) {
    assert(x.status === 'rejected' && x.route && x.lines)
    return { status: x.status, route: x.route, lines: x.lines } as const
  }
  return difficulty(observed(a), observed(b))
}
function choose(n: number, k: number) {
  if (k < 0 || k > n) return 0
  let r = 1
  for (let i = 1; i <= Math.min(k, n - k); i++) r = (r * (n - i + 1)) / i
  return r
}
type Group = { n: number; recovered: number; complete: number; completeRecovered: number }
// Test enrichment of later verifications among first rejections with a
// complete route. Condition on the observed margins separately in each band.
export function stratifiedTail(groups: Group[]) {
  let distribution = [1],
    observed = 0
  for (const { n, recovered, complete, completeRecovered } of groups) {
    assert(
      [n, recovered, complete, completeRecovered].every((x) => Number.isSafeInteger(x) && x >= 0),
    )
    assert(
      completeRecovered <= Math.min(complete, recovered) &&
        complete + recovered - completeRecovered <= n,
    )
    observed += completeRecovered
    const next = Array<number>(distribution.length + recovered).fill(0)
    for (let k = 0; k <= recovered; k++) {
      const probability =
        (choose(complete, k) * choose(n - complete, recovered - k)) / choose(n, recovered)
      distribution.forEach((p, i) => {
        next[i + k] += p * probability
      })
    }
    distribution = next
  }
  return Math.min(
    1,
    distribution.slice(observed).reduce((a, b) => a + b, 0),
  )
}
export function ranking(rows: Family[]) {
  const base = rows.slice(0, design.initial)
  const sample = base.filter((r) => r.first.status === 'rejected')
  const strong = (r: Family) => r.first.route === 'complete'
  const recovered = (r: Family) => verified(r.second) || verified(r.pair?.xhigh ?? null)
  function group(rs: Family[]): Group {
    return {
      n: rs.length,
      recovered: rs.filter(recovered).length,
      complete: rs.filter(strong).length,
      completeRecovered: rs.filter((r) => strong(r) && recovered(r)).length,
    }
  }
  const all = group(sample),
    early = group(sample.filter((r) => r.band === 'early')),
    late = group(sample.filter((r) => r.band === 'late'))
  const lower = all.n - all.complete
  const gap =
    lower && all.complete
      ? all.completeRecovered / all.complete - (all.recovered - all.completeRecovered) / lower
      : null
  const p =
    base.length === design.initial && !base.some((r) => r.interruption)
      ? stratifiedTail([early, late])
      : null
  const supported =
    all.complete >= design.minGroup &&
    lower >= design.minGroup &&
    all.recovered >= design.minRecoveries
  const signal =
    supported && p !== null && p <= design.alpha && gap !== null && gap >= design.minimumGap
  return { offers: base.length, all, early, late, gap, p, supported, signal }
}
export function sumCost(items: Cost[]) {
  const out = cost()
  for (const x of items) for (const k of Object.keys(out) as (keyof Cost)[]) out[k] += x[k]
  return out
}
export const policies = ['stop', 'medium', 'always', 'rated', 'short', 'blank'] as const
export type Policy = (typeof policies)[number]
type Rule = 'rated' | 'short' | 'blank'
function deferred(p: NonNullable<Family['pair']>, rule: Rule) {
  if (rule === 'blank') {
    assert(p.control)
    return p.control.issue === 'empty'
  }
  return rule === 'rated' ? p.decision.wouldDefer : p.decision.short
}
function path(r: Family, k: Policy) {
  const steps = [r.first.cost]
  if (r.second) steps.push(r.second.cost)
  let win = verified(r.first) || verified(r.second)
  if (r.pair && k !== 'stop') {
    const p = r.pair
    if (k === 'blank') {
      assert(p.control)
      steps.push(p.control.cost)
    }
    if (k === 'always' || k === 'medium' || !deferred(p, k)) {
      const final = k === 'medium' ? p.medium : p.xhigh
      steps.push(final.cost)
      win = verified(final)
    }
  }
  return { cost: sumCost(steps), win }
}
export function policy(rows: Family[], k: Policy) {
  const jobs = rows.map((r) => path(r, k))
  const total = sumCost(jobs.map((j) => j.cost))
  function within(unit: 'tokens' | 'activeMs', cap: number) {
    let reached = 0,
      solved = 0,
      spent = 0
    for (const job of jobs) {
      if (spent + job.cost[unit] > cap) break
      spent += job.cost[unit]
      reached++
      if (job.win) solved++
    }
    return { cap, reached, solved, spent }
  }
  return {
    offered: rows.length,
    solved: jobs.filter((x) => x.win).length,
    ...total,
    tokensPrefix: within('tokens', design.fixedTokens),
    timePrefix: within('activeMs', design.fixedMs),
  }
}
export function safety(rows: Family[], rule: Rule) {
  const eligible = rows.filter((r) => r.pair !== null)
  let mediumOnlyRisk = 0,
    mediumUnknown = 0,
    keptWins = 0,
    checked = 0
  const evidence = reviewStops(
    eligible.map((r) => {
      const p = r.pair!
      const stopped = deferred(p, rule)
      if (!stopped && verified(p.xhigh)) keptWins++
      if (stopped && !verdict(p.medium)) mediumUnknown++
      if (stopped && verified(p.medium) && !verified(p.xhigh)) mediumOnlyRisk++
      if (verdict(p.xhigh)) checked++
      const before = path(r, 'always').cost,
        after = path(r, rule).cost
      return {
        family: r.family,
        stopped,
        solved: !verdict(p.xhigh) ? null : verified(p.xhigh),
        seconds: before.activeMs / 1000,
        tokens: before.tokens,
        savedSeconds: (before.activeMs - after.activeMs) / 1000,
        savedTokens: before.tokens - after.tokens,
      }
    }),
  )
  // The extra-high comparison alone cannot show that a medium-only rescue
  // would have been preserved. Either missed opportunity vetoes a stop.
  const gate = mediumOnlyRisk
    ? 'failed'
    : mediumUnknown && evidence.gate === 'passed'
      ? 'inconclusive'
      : evidence.gate
  return { ...evidence, gate, checked, mediumOnlyRisk, mediumUnknown, keptWins }
}
export function planningChance(n: number, stops: number) {
  assert(n === design.initial && Number.isSafeInteger(stops) && stops >= 0 && stops <= n)
  const left = design.offers - n,
    rate = Math.min(1, stops / n + design.planningMargin)
  let chance = 0
  for (let j = design.minStops - stops; j <= left; j++)
    chance += choose(left, j) * rate ** j * (1 - rate) ** (left - j)
  return Math.min(1, chance)
}
export type Stop =
  | 'integrity'
  | 'low_yield'
  | 'lost_proof'
  | 'incomplete'
  | 'no_retained_win'
  | 'insufficient_support'
  | 'safety_sample'
  | 'panel_end'
  | 'reserve'
export function decide(rows: Family[]): Stop | null {
  const n = rows.length
  assert(n > 0 && n <= design.offers)
  const last = rows[n - 1]
  assert.equal(last.first.status === 'rejected', !!last.second || !!last.interruption)
  if (last.interruption) assert(!last.second && !last.pair)
  assert.equal(last.second?.status === 'rejected', !!last.pair)
  if (last.pair) {
    assert.equal(!!last.pair.control, n <= design.initial)
    assert.deepEqual(last.pair.decision, predict(last.first, last.second!))
  }
  if (
    n === design.viability &&
    (rows.filter((r) => verdict(r.first)).length < design.firstVerdicts ||
      rows.filter((r) => r.pair).length < design.minPairs)
  )
    return 'low_yield'
  // The fixed ranking endpoint is independent of the optional safety sample.
  if (n < design.initial) return null
  const s = safety(rows, 'rated')
  if (s.missed || s.mediumOnlyRisk) return 'lost_proof'
  if (rows.some((r) => r.interruption) || s.incomplete || s.mediumUnknown) return 'incomplete'
  if (!s.keptWins) return 'no_retained_win'
  if (n === design.initial && planningChance(n, s.changed) < design.minChance)
    return 'insufficient_support'
  if (s.changed >= design.minStops) return 'safety_sample'
  if (s.changed + design.offers - n < design.minStops) return 'insufficient_support'
  return n === design.offers ? 'panel_end' : null
}
export function report(rows: Family[], stop: Stop) {
  assert.equal(new Set(rows.map((r) => r.family)).size, rows.length)
  const opening = rows.slice(0, design.initial)
  const policyTable = (input: Family[], keys: readonly Policy[]) =>
    Object.fromEntries(keys.map((k) => [k, policy(input, k)]))
  const pairs = rows.filter((r) => r.pair)
  const physical = sumCost(
    rows.flatMap((r) =>
      [r.first, r.second, r.pair?.control, r.pair?.medium, r.pair?.xhigh].flatMap((x) =>
        x ? [x.cost] : [],
      ),
    ),
  )
  const safetySample = safety(rows, 'rated')
  const interruptions = rows.filter((r) => r.interruption).length
  return {
    stop,
    ...(interruptions ? { interruptions } : {}),
    physical,
    offers: rows.length,
    paired: pairs.length,
    firstVerdicts: rows.filter((r) => verdict(r.first)).length,
    ranking: ranking(rows),
    comparison: policyTable(opening, policies),
    screens: {
      rated: safety(opening, 'rated'),
      blank: safety(opening, 'blank'),
      short: safety(opening, 'short'),
    },
    planning:
      opening.length === design.initial
        ? planningChance(design.initial, safety(opening, 'rated').changed)
        : null,
    safetySample,
    full: policyTable(rows, ['stop', 'medium', 'always', 'rated', 'short']),
    enabled: false,
    rows,
  }
}
