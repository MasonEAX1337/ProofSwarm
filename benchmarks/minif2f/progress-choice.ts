import assert from 'node:assert/strict'
import { z } from 'zod'
import {
  adaptive,
  bill,
  policies,
  portfolioSteps,
  trace,
  type Batch,
  type Step,
} from './adaptive.ts'
import { pairedInterval } from '../../server/forecast/statistics.ts'
import { state, type State } from './progress-probe.ts'

const observation = z.object({ ms: z.int().positive(), state: state.nullable() }).strict()
export type Measurement = z.infer<typeof observation>
export type Picks = { repairs: number[][]; extra: number[] }
const arms = [...policies, 'transfer', 'activity', 'progress'] as const
type Arm = (typeof arms)[number]
const mapArms = <T>(f: (a: Arm) => T) =>
  Object.fromEntries(arms.map((a) => [a, f(a)])) as Record<Arm, T>
export function evidence(x: State | null) {
  if (!x || x.goals !== 1) return 0
  return x.gap ? 3 : x.reduced ? 2 : x.facts ? 1 : 0
}
// Only batch positions and measurements are visible at the decision boundary.
export function pick(
  method: 'progress' | 'activity',
  offers: { index: number; state: State | null }[],
  left: number,
) {
  const inputs = z
    .array(z.object({ index: z.int().nonnegative(), state: state.nullable() }).strict())
    .max(6)
    .parse(offers)
  assert(new Set(inputs.map((x) => x.index)).size === inputs.length)
  assert(Number.isInteger(left) && left >= 0 && left <= adaptive.slots)
  return inputs
    .map((x) => ({
      index: x.index,
      score: method === 'progress' ? evidence(x.state) : Number((x.state?.steps ?? 0) >= 2),
    }))
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score || x.index - y.index)
    .slice(0, left)
    .map((x) => x.index)
}

function choose(
  group: Batch[],
  measure: ReadonlyMap<number, Measurement>,
  method: 'progress' | 'activity',
) {
  let left: number = adaptive.slots
  const repairs = group.slice(0, 2).map((b) => {
    const visible = b.rows
      .filter((r) => r.first.status === 'rejected')
      .map((r) => ({ index: r.index, state: measure.get(r.index)!.state }))
    const chosen = pick(method, visible, left)
    left -= chosen.length
    return chosen
  })
  const extra = group[2].rows.slice(0, left).map((x) => x.index)
  return { repairs, extra }
}
function withTime(path: Step[], measure: ReadonlyMap<number, Measurement>) {
  return path.map((s) => {
    const ms = s.id.startsWith('p') ? measure.get(Number(s.id.slice(1)))?.ms : undefined
    if (ms === undefined) return s
    const c = s.attempt.cost
    return {
      ...s,
      attempt: {
        ...s.attempt,
        cost: { ...c, checkerMs: c.checkerMs + ms, activeMs: c.activeMs + ms },
      },
    }
  })
}
const sum = (a: number[]) => a.reduce((n, x) => n + x, 0)
export function compareProgress(
  batches: Batch[],
  measure: ReadonlyMap<number, Measurement>,
  transfer: Picks[],
) {
  assert(batches.length === 12 && transfer.length === 4)
  const rows = batches.flatMap((b) => b.rows)
  assert(
    rows.length === 72 &&
      new Set(rows.map((r) => r.family)).size === 72 &&
      new Set(rows.map((r) => r.target)).size === 72,
  )
  const eligible = rows.filter((r, i) => {
    assert.equal(r.index, i)
    const tested = i % 18 < 12 && r.first.status === 'rejected'
    assert.equal(!!r.second, tested)
    if (tested) {
      assert(r.second?.status === 'verified' || r.second?.status === 'rejected')
      observation.parse(measure.get(i))
    }
    return tested
  })
  assert(eligible.length && eligible.length === measure.size)
  const ms = sum([...measure.values()].map((x) => x.ms))
  const groups = transfer.map((prior, i) => {
    const group = batches.slice(3 * i, 3 * i + 3)
    assert(group.every((b) => b.rows.length === 6))
    const plan = {
      progress: choose(group, measure, 'progress'),
      activity: choose(group, measure, 'activity'),
      transfer: prior,
    }
    const paths = mapArms((a) => {
      if (a !== 'progress' && a !== 'activity' && a !== 'transfer') return trace(group, a)
      const { repairs, extra } = plan[a]
      return portfolioSteps(group, repairs, extra)
    })
    return {
      paths,
      plan,
      freshWins: group[2].rows.filter((r) => r.first.status === 'verified').length,
    }
  })
  const raw = mapArms((a) => groups.flatMap((g) => g.paths[a]))
  const charged = mapArms((a) =>
    a === 'progress' || a === 'activity' ? withTime(raw[a], measure) : raw[a],
  )
  const totals = mapArms((a) => bill(charged[a]))
  const free = mapArms((a) => bill(raw[a]))
  for (const a of arms) {
    assert(totals[a].cost.calls === 72 && totals[a].cost.tokens <= 72 * adaptive.level.tokens)
    assert.equal(
      totals[a].cost.activeMs - free[a].cost.activeMs,
      a === 'progress' || a === 'activity' ? ms : 0,
    )
  }
  function match(paths: typeof raw) {
    const tokens = Math.min(...arms.map((a) => bill(paths[a]).cost.tokens))
    const activeMs = Math.min(...arms.map((a) => bill(paths[a]).cost.activeMs))
    return { tokens, activeMs, totals: mapArms((a) => bill(paths[a], tokens, activeMs)) }
  }
  const joint = match(charged)
  const detail = groups.map(({ paths, plan, freshWins }) => {
    const solved = mapArms((a) => bill(paths[a]).solved)
    const p = bill(paths.progress)
    return {
      plan,
      solved,
      delta: solved.progress - solved.fresh,
      averageGain: p.recovered - (p.repairs * freshWins) / 6,
    }
  })
  const delta = detail.map((d) => d.delta)
  const flex = new Set(raw.flex.map((s) => s.id))
  const counts = eligible.map((r) => {
    const x = measure.get(r.index)!.state
    return { x, won: Number(r.second!.status === 'verified') }
  })
  const tally = (predicate: (x: State | null) => boolean) => {
    const selected = counts.filter((c) => predicate(c.x))
    return { cases: selected.length, recovered: sum(selected.map((c) => c.won)) }
  }
  const signals = {
    all: tally(() => true),
    measured: tally((x) => !!x),
    facts: tally((x) => !!x?.facts),
    reduced: tally((x) => !!x?.reduced),
    gap: tally((x) => !!x?.gap),
    oneGoal: tally((x) => x?.goals === 1),
    positive: tally((x) => !!evidence(x)),
    other: tally((x) => !evidence(x)),
  }
  const comparison = {
    coverage: signals.measured.cases / eligible.length,
    changedFresh: totals.progress.repairs,
    changedFlex: raw.progress.filter((s) => !flex.has(s.id)).length,
    gain: sum(delta),
    winningGroups: delta.filter((d) => d > 0).length,
    lead:
      totals.progress.solved -
      Math.max(
        ...arms.filter((a) => a !== 'progress' && a !== 'fresh').map((a) => totals[a].solved),
      ),
    jointGain: joint.totals.progress.solved - joint.totals.fresh.solved,
    averageGain: sum(detail.map((x) => x.averageGain)),
    interval95: pairedInterval(delta.map((n) => n / 18)),
  }
  const passed = {
    coverage: comparison.coverage >= 0.8,
    changes: comparison.changedFresh >= 4 && comparison.changedFlex >= 4,
    gain: comparison.gain >= 2,
    breadth: comparison.winningGroups >= 2,
    others: comparison.lead > 0,
    joint: comparison.jointGain > 0,
    order: comparison.averageGain > 0,
  }
  return {
    ms,
    signals,
    detail,
    totals,
    joint,
    free: { totals: free, joint: match(raw) },
    comparison,
    passed,
    warrantsTrial: Object.values(passed).every(Boolean),
    enabled: false,
    providerCalls: 0,
    probability: null,
  }
}
