import assert from 'node:assert/strict'
import { repairPriority } from '../../server/forecast/difficulty.ts'
import { portfolioGate } from '../../server/forecast/models.ts'
import { sha } from '../../verifier/official/pins.ts'
import { cost, study } from './budget-study.ts'
import { stratifiedTail, type Attempt } from './difficulty-evidence.ts'
import { concurrency } from './priority-workers.ts'

export const priority = {
  campaign: 'repair-priority-1',
  model: study.model,
  effort: 'medium',
  concurrency,
  level: study.levels.medium,
  checkerMs: study.checkerMs,
  blocks: 9,
  width: 6,
  quota: 3,
  after: 40,
  blockSeconds: 4800,
  caps: { calls: 108, tokens: 2100000, seconds: 10800 },
  checkpoint: 4,
  minEligible: 12,
  minChanged: 2,
  finalChanged: 5,
  uniformTail: 0.05,
  minimumGain: 0.05,
} as const
export type Offer = {
  index: number
  target: string
  family: string
  band: 'early' | 'late'
  first: Attempt
}
export type Row = Offer & { second: Attempt | null }
type Cost = ReturnType<typeof cost>
export function choices(offers: Offer[]) {
  const eligible = offers.filter((x) => x.first.status === 'rejected')
  const proposed = repairPriority(
    eligible.map(({ family, first }) => ({ family, status: first.status, route: first.route })),
  )
  const picks = (ids: string[]) =>
    ids.slice(0, priority.quota).map((f) => eligible.find((x) => x.family === f)!.index)
  const order = (x: Offer) => sha(priority.campaign + '|repair|' + x.target)
  return {
    fifo: picks(proposed.original),
    cheap: picks(
      [...eligible].sort((a, b) => a.first.cost.tokens - b.first.cost.tokens).map((x) => x.family),
    ),
    priority: picks(proposed.proposed),
    // Keep the order of physical execution independent of every ranking.
    dispatch: [...eligible].sort((a, b) => (order(a) < order(b) ? -1 : 1)).map((x) => x.index),
  }
}
export type Block = { rows: Row[]; picks: ReturnType<typeof choices> }
const arms = ['fifo', 'cheap', 'priority'] as const
type Arm = (typeof arms)[number]
function total(attempts: Attempt[]) {
  const c = cost()
  for (const x of attempts) for (const k of Object.keys(c) as (keyof Cost)[]) c[k] += x.cost[k]
  return c
}
const wins = (a: Attempt[]) => a.filter((x) => x.status === 'verified').length
function repairs(b: Block, arm: Arm | 'dispatch') {
  return b.picks[arm].map((i) => {
    const x = b.rows.find((r) => r.index === i)?.second
    assert(x)
    return x
  })
}
function differences(b: Block, arm: 'fifo' | 'cheap') {
  return b.picks.priority.filter((i) => !b.picks[arm].includes(i)).length
}
function compare(b: Block) {
  const direct = wins(b.rows.map((r) => r.first))
  return {
    direct,
    recovered: wins(repairs(b, 'dispatch')),
    fifo: direct + wins(repairs(b, 'fifo')),
    cheap: direct + wins(repairs(b, 'cheap')),
    priority: direct + wins(repairs(b, 'priority')),
    changedFIFO: differences(b, 'fifo'),
    changedCheap: differences(b, 'cheap'),
  }
}
function unknowns(b: Block) {
  return b.rows
    .flatMap((r) => (r.second ? [r.first, r.second] : [r.first]))
    .filter((x) => x.status === 'checker_unknown').length
}
const count = (blocks: Block[], key: keyof ReturnType<typeof compare>) =>
  blocks.reduce((s, b) => s + compare(b)[key], 0)
export function stopping(blocks: Block[]) {
  if (!blocks.length) return null
  if (unknowns(blocks.at(-1)!) >= 2 || blocks.reduce((n, b) => n + unknowns(b), 0) >= 3)
    return 'checker_faults'
  if (blocks.length === priority.checkpoint) {
    if (blocks.flatMap((b) => b.picks.dispatch).length < priority.minEligible)
      return 'too_few_eligible'
    if (!count(blocks, 'recovered')) return 'no_repair_gain'
    if (count(blocks, 'changedFIFO') < priority.minChanged) return 'too_few_choices'
  }
  if (blocks.length === priority.blocks) return 'complete'
  // Even all remaining slots winning exclusively for priority must leave
  // a path to the minimum useful gain. No early declaration of success.
  const possible = (priority.blocks - blocks.length) * priority.quota
  const best = count(blocks, 'priority') + possible
  if (
    best - count(blocks, 'fifo') < priority.blocks * priority.width * priority.minimumGain ||
    best <= count(blocks, 'cheap') ||
    count(blocks, 'changedFIFO') + possible < priority.finalChanged
  )
    return 'unreachable'
  return null
}

// Sensitivity only. Pay all probes, then the selected repairs in policy
// order, without skipping an unaffordable call. This is not a wall clock.
function path(blocks: Block[], arm: Arm, tokens = Infinity, ms = Infinity) {
  const first = blocks.flatMap((b) => b.rows.map((x) => x.first))
  const used = [...first]
  let c = total(first)
  assert(c.tokens <= tokens && c.activeMs <= ms)
  for (const r of blocks.flatMap((b) => repairs(b, arm))) {
    if (c.tokens + r.cost.tokens > tokens || c.activeMs + r.cost.activeMs > ms) break
    used.push(r)
    c = total(used)
  }
  return { solved: wins(used), cost: c }
}
export function comparison(blocks: Block[]) {
  const paths = (tokens?: number, ms?: number) => ({
    fifo: path(blocks, 'fifo', tokens, ms),
    cheap: path(blocks, 'cheap', tokens, ms),
    priority: path(blocks, 'priority', tokens, ms),
  })
  const policies = paths()
  const totals = arms.map((a) => policies[a].cost)
  assert(
    totals.every(
      (c) =>
        c.calls === totals[0].calls &&
        c.calls <= blocks.length * (priority.width + priority.quota) &&
        c.tokens <= c.calls * priority.level.tokens,
    ),
  )
  const tokens = Math.min(...totals.map((c) => c.tokens)),
    ms = Math.min(...totals.map((c) => c.activeMs))
  const paired = portfolioGate(
    blocks.map((b, i) => {
      const v = compare(b)
      return {
        id: 'block-' + i,
        offered: b.rows.length,
        writer: v.fifo,
        costOnly: v.cheap,
        candidate: v.priority,
        capViolation: false,
        unknownUsage: false,
        cohortBreach: false,
      }
    }),
    priority.blocks,
  )
  const groups = blocks.map((b) => ({
    n: b.picks.dispatch.length,
    recovered: compare(b).recovered,
    complete: b.picks.priority.length,
    completeRecovered: wins(repairs(b, 'priority')),
  }))
  const direct = count(blocks, 'direct')
  const uniformExpected =
    direct + groups.reduce((v, g) => v + (g.n ? (g.complete * g.recovered) / g.n : 0), 0)
  const changedFIFO = count(blocks, 'changedFIFO'),
    changedCheap = count(blocks, 'changedCheap')
  const unknown = blocks.reduce((s, b) => s + unknowns(b), 0)
  const full = stopping(blocks) === 'complete' && !unknown && changedFIFO >= priority.finalChanged
  const uniformAtLeastPriority = full ? stratifiedTail(groups) : null
  const common = {
    tokens,
    ms,
    tokenOnly: paths(tokens),
    timeOnly: paths(Infinity, ms),
    joint: paths(tokens, ms),
  }
  const worthReplicating =
    paired.gate === 'passed' &&
    uniformAtLeastPriority !== null &&
    uniformAtLeastPriority <= priority.uniformTail &&
    common.joint.priority.solved > Math.max(common.joint.fifo.solved, common.joint.cheap.solved)
  return {
    policies,
    direct,
    recovered: count(blocks, 'recovered'),
    changedFIFO,
    changedCheap,
    unknown,
    uniformExpected,
    uniformAtLeastPriority,
    paired,
    common,
    worthReplicating,
    enabled: false,
    probability: null,
  }
}
