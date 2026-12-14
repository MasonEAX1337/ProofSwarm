import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { portfolioGate } from '../../server/forecast/models.ts'
import { pairedInterval } from '../../server/forecast/statistics.ts'
import { repairPriority } from '../../server/forecast/difficulty.ts'
import { exact } from './escalation-evidence.ts'
import { cost, study } from './budget-study.ts'
import type { Attempt } from './difficulty-evidence.ts'
import type { Offer } from './priority-evidence.ts'
import type { Task } from './panel.ts'

export const adaptive = {
  campaign: 'adaptive-repairs-1',
  model: study.model,
  level: study.levels.medium,
  checkerMs: study.checkerMs,
  concurrency: 3,
  width: 6,
  blocks: 45,
  portfolios: 15,
  groupSize: 3,
  slots: 6,
  local: 3,
  blockSeconds: 4800,
  caps: { calls: 450, tokens: 6900000, seconds: 28800 },
  viability: 4,
  minEligible: 12,
  minMoves: 4,
  alpha: 0.05,
  minimum: 0.05,
} as const
const { width, slots, portfolios, groupSize } = adaptive
export const policies = ['flex', 'fixed', 'fifo', 'cheap', 'fresh', 'screen'] as const
type Policy = (typeof policies)[number]
const baselines = ['fixed', 'fifo', 'cheap', 'fresh', 'screen'] as const
type Baseline = (typeof baselines)[number]
type Selections = Record<Policy, number[]>
type Picks = { repairs: Selections; extra: Selections | null; dispatch: number[] }
type Input = Omit<Offer, 'band'> & { band: string }
export type Batch = { rows: (Input & { second: Attempt | null })[]; picks: Picks }
function byPolicy<T>(f: (a: Policy) => T) {
  return Object.fromEntries(policies.map((a) => [a, f(a)])) as Record<Policy, T>
}
export function book(t: Task) {
  assert(t.stratum === 'proofnet' && t.family.startsWith('proofnet_'))
  return t.family.slice('proofnet_'.length).replace(/_\d.*$/, '')
}

// Only the first two batches have repair opportunities. Commit the exact
// extra probe positions with batch two before any of their answers exist.
export function allocate(offers: Input[], previous: Picks[]): Picks {
  const step = previous.length % groupSize
  assert(offers.length === width && offers.every((v, i) => v.index === previous.length * width + i))
  if (step === 2) {
    const extra = previous.at(-1)!.extra
    assert(extra)
    return { repairs: byPolicy(() => []), extra, dispatch: [] }
  }
  const eligible = offers.filter((v) => v.first.status === 'rejected')
  const ranked = repairPriority(
    eligible.map((x) => ({ family: x.family, status: x.first.status, route: x.first.route })),
  )
  const ids = (a: Input[]) => a.map((v) => v.index)
  const complete = ids(eligible.filter((x) => x.first.route === 'complete'))
  const fixed = ranked.proposed
    .slice(0, adaptive.local)
    .map((f) => eligible.find((x) => x.family === f)!.index)
  const spent = (a: Policy) => (step === 0 ? 0 : previous.at(-1)!.repairs[a].length)
  const repairs = {
    flex: complete.slice(0, slots - spent('flex')),
    fixed,
    fifo: ids(eligible).slice(0, adaptive.local),
    cheap: ids([...eligible].sort((a, b) => a.first.cost.tokens - b.first.cost.tokens)).slice(
      0,
      adaptive.local,
    ),
    fresh: [],
    screen: complete.slice(0, adaptive.local),
  }
  const extra =
    step === 0
      ? null
      : byPolicy((a) =>
          Array.from(
            { length: slots - spent(a) - repairs[a].length },
            (_, i) => (previous.length + 1) * width + i,
          ),
        )
  // Blind full audit of any skipped repair. No strategy sees those results.
  const order = (x: Input) => sha(adaptive.campaign + '|audit|' + x.target)
  return {
    repairs,
    extra,
    dispatch: ids([...eligible].sort((a, b) => (order(a) < order(b) ? -1 : 1))),
  }
}
export type Step = { id: string; attempt: Attempt }
export function trace(group: Batch[], a: Policy) {
  const [one, two, extra] = group
  assert.deepEqual(two.picks.extra, extra.picks.extra)
  return portfolioSteps(group, [one.picks.repairs[a], two.picks.repairs[a]], two.picks.extra![a])
}
export function portfolioSteps(group: Batch[], repairs: number[][], more: number[]) {
  assert(group.length === 3 && repairs.length === 2)
  const extra = group[2]
  assert.deepEqual(
    more,
    extra.rows.slice(0, more.length).map((r) => r.index),
  )
  const path: Step[] = []
  for (const [k, b] of group.slice(0, 2).entries()) {
    for (const r of b.rows) path.push({ id: 'p' + r.index, attempt: r.first })
    for (const i of repairs[k]) {
      const r = b.rows.find((v) => v.index === i)!
      assert(r.first.status === 'rejected' && r.second)
      path.push({ id: 'r' + i, attempt: r.second })
    }
  }
  for (const i of more)
    path.push({ id: 'p' + i, attempt: extra.rows.find((r) => r.index === i)!.first })
  assert(path.length === 18 && new Set(path.map((x) => x.id)).size === 18)
  return path
}
export function bill(steps: Step[], tokens = Infinity, ms = Infinity) {
  const usage = cost()
  let solved = 0,
    repairs = 0,
    recovered = 0
  for (const { id, attempt } of steps) {
    const c = attempt.cost
    if (usage.tokens + c.tokens > tokens || usage.activeMs + c.activeMs > ms) break
    for (const k of Object.keys(usage) as (keyof typeof usage)[]) usage[k] += c[k]
    const win = Number(attempt.status === 'verified')
    solved += win
    if (id.startsWith('r')) {
      repairs++
      recovered += win
    }
  }
  return { solved, repairs, recovered, cost: usage }
}
function groups(batches: Batch[]) {
  return Array.from({ length: Math.floor(batches.length / groupSize) }, (_, i) => {
    const group = batches.slice(groupSize * i, groupSize * (i + 1))
    return byPolicy((a) => trace(group, a))
  })
}
function contrast(paths: ReturnType<typeof groups>, a: Baseline) {
  const delta = paths.map((p) => bill(p.flex).solved - bill(p[a]).solved)
  const wins = delta.filter((x) => x > 0).length,
    losses = delta.filter((x) => x < 0).length
  let changed = 0,
    exclusiveUnknown = 0
  for (const p of paths) {
    const extra = (x: Policy, y: Policy) => p[x].filter((u) => !p[y].some((v) => u.id === v.id))
    const add = extra('flex', a),
      remove = extra(a, 'flex')
    assert(add.length === remove.length)
    changed += add.length
    exclusiveUnknown += [...add, ...remove].filter(
      (x) => !['verified', 'rejected'].includes(x.attempt.status),
    ).length
  }
  const net = delta.reduce((n, v) => n + v, 0)
  return { delta, net, wins, losses, ties: paths.length - wins - losses, changed, exclusiveUnknown }
}
function directional(w: number, l: number) {
  if (w === l && w === 0) return 1
  return w > l ? exact(w, l) / 2 : 1 - (w ? exact(w - 1, l + 1) / 2 : 0)
}
const attempts = (b: Batch) => b.rows.flatMap((x) => (x.second ? [x.first, x.second] : [x.first]))
const faults = (b: Batch) => attempts(b).filter((x) => x.status === 'checker_unknown').length
export function stopAdaptive(batches: Batch[]) {
  if (!batches.length) return null
  if (faults(batches.at(-1)!) >= 2 || batches.reduce((s, b) => s + faults(b), 0) >= 3)
    return 'checker_faults'
  if (batches.length % groupSize) return null
  const paths = groups(batches)
  if (paths.length === portfolios) return 'complete'
  const fixed = contrast(paths, 'fixed')
  if (paths.length === adaptive.viability) {
    const repairs = batches.flatMap((b) => b.rows.flatMap((r) => (r.second ? [r.second] : [])))
    if (repairs.length < adaptive.minEligible) return 'too_few_eligible'
    if (!repairs.some((x) => x.status === 'verified')) return 'no_verified_repair'
    if (fixed.changed < adaptive.minMoves) return 'too_few_changes'
  }
  const left = portfolios - paths.length
  // An optimistic bound: win every remaining portfolio and gain all six
  // discretionary calls against each comparator. Never stop for early success.
  if (directional(fixed.wins + left, fixed.losses) > adaptive.alpha) return 'direction_unreachable'
  if (
    contrast(paths, 'fifo').net + slots * left < adaptive.minimum * portfolios * 18 ||
    ['fixed', 'cheap', 'fresh'].some((a) => contrast(paths, a as Baseline).net + slots * left <= 0)
  )
    return 'gain_unreachable'
  return null
}

export function scoreAdaptive(batches: Batch[]) {
  const paths = groups(batches)
  const runs = (tokens?: number, ms?: number) =>
    byPolicy((a) =>
      bill(
        paths.flatMap((p) => p[a]),
        tokens,
        ms,
      ),
    )
  const totals = runs()
  for (const v of Object.values(totals))
    assert(
      v.cost.calls === paths.length * 18 && v.cost.tokens <= v.cost.calls * adaptive.level.tokens,
    )
  const tokens = Math.min(...Object.values(totals).map((x) => x.cost.tokens))
  const ms = Math.min(...Object.values(totals).map((x) => x.cost.activeMs))
  const joint = runs(tokens, ms)
  const paired = portfolioGate(
    paths.map((p, i) => ({
      id: 'portfolio-' + i,
      offered: 18,
      candidate: bill(p.flex).solved,
      writer: bill(p.fifo).solved,
      costOnly: bill(p.cheap).solved,
      capViolation: false,
      unknownUsage: false,
      cohortBreach: false,
    })),
    portfolios,
  )
  const comparisons = Object.fromEntries(
    baselines.map((a) => {
      const c = contrast(paths, a)
      return [a, { ...c, interval95: pairedInterval(c.delta.map((v) => v / 18)) }]
    }),
  ) as Record<
    Baseline,
    ReturnType<typeof contrast> & { interval95: ReturnType<typeof pairedInterval> }
  >
  const complete = stopAdaptive(batches) === 'complete' && !batches.some(faults)
  const primary = comparisons.fixed
  const signTail = complete ? directional(primary.wins, primary.losses) : null
  const worthReplicating =
    signTail !== null &&
    signTail <= adaptive.alpha &&
    paired.gate === 'passed' &&
    (['fixed', 'fresh', 'fifo', 'cheap'] as const).every((a) => {
      const c = comparisons[a]
      return (
        c.interval95 &&
        c.interval95[0] > 0 &&
        c.net > c.exclusiveUnknown &&
        joint.flex.solved > joint[a].solved
      )
    })
  return {
    portfolios: paths.length,
    incompleteBatches: batches.length % groupSize,
    totals,
    comparisons,
    paired,
    signTail,
    common: { tokens, ms, joint, tokensOnly: runs(tokens), activeOnly: runs(Infinity, ms) },
    worthReplicating,
    enabled: false,
    probability: null,
  }
}
export const rules = {
  protocol: adaptive,
  classify: book,
  choices: allocate,
  stopping: stopAdaptive,
  comparison: scoreAdaptive,
  groupSize,
  reserve: {
    calls: 30,
    tokens: 30 * adaptive.level.tokens,
    seconds: groupSize * adaptive.blockSeconds,
  },
}
