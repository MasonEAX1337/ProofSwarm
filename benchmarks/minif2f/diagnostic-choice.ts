import assert from 'node:assert/strict'
import {
  fitDiagnostics,
  methods,
  type Example,
  type Signal,
  type Method,
} from '../../server/forecast/repair-choice.ts'
import { pairedInterval } from '../../server/forecast/statistics.ts'
import {
  adaptive,
  policies,
  trace,
  bill,
  portfolioSteps,
  type Batch,
  type Step,
} from './adaptive.ts'

type Row = Batch['rows'][number]
export type Signals = ReadonlyMap<string, Signal>
type Model = ReturnType<ReturnType<typeof fitDiagnostics>['adapt']>
const eligible = (x: Row) => x.first.status === 'rejected' && x.first.route === 'complete'
function inputs(rows: Row[], logs: Signals) {
  return rows.filter(eligible).map((x) => {
    const signal = logs.get(x.target)
    assert(signal, 'Missing first diagnostic')
    return { index: x.index, signal }
  })
}
export function training(rows: Row[], logs: Signals) {
  const kept: Example[] = []
  const excluded: Record<string, number> = {}
  for (const r of rows.filter(eligible)) {
    const signal = logs.get(r.target)
    assert(signal)
    const status = r.second?.status ?? 'unavailable'
    if (status === 'verified' || status === 'rejected')
      kept.push({ family: r.family, signal, solved: status === 'verified' })
    else excluded[status] = (excluded[status] ?? 0) + 1
  }
  return { kept, excluded }
}
function domain(groups: Batch[][], signals: Signals) {
  const rows = groups.flat(2).flatMap((b) => b.rows)
  const core = groups.flatMap((g) => g.slice(0, 2).flatMap((b) => b.rows))
  const { kept, excluded } = training(core, signals)
  assert.deepEqual(excluded, {})
  return {
    repairs: kept,
    attempts: rows.length,
    direct: rows.filter((x) => x.first.status === 'verified').length,
  }
}

// Receives only assignment positions and current, redacted feedback. A
// later batch cannot change the balance already spent in an earlier one.
export function spend(
  model: Model,
  method: Method,
  visible: { index: number; signal: Signal }[],
  balance: number,
) {
  const { selected, scores } = model.propose(
    method,
    visible.map((x) => x.signal),
    balance,
  )
  return { indices: selected.map((i) => visible[i].index), scores }
}
function evaluate(group: Batch[], signals: Signals, model: Model, method: Method) {
  let balance: number = adaptive.slots
  const decisions = group.slice(0, 2).map((b) => {
    const visible = inputs(b.rows, signals)
    const d = spend(model, method, visible, balance)
    balance -= d.indices.length
    return { ...d, visible }
  })
  const repairs = decisions.map((d) => d.indices)
  const extra = group[2].rows.slice(0, balance).map((r) => r.index)
  const steps = portfolioSteps(group, repairs, extra)
  const errors = decisions.flatMap((d, k) =>
    d.visible.map((x, i) => {
      const a = group[k].rows.find((v) => v.index === x.index)!.second
      assert(a && (a.status === 'verified' || a.status === 'rejected'))
      const y = Number(a.status === 'verified')
      const score = d.scores[i]
      return {
        covered: score !== null,
        loss: ((score ?? model.base) - y) ** 2,
        baseline: (model.base - y) ** 2,
      }
    }),
  )
  return { steps, errors, repairs, extra }
}
const names = [...policies, ...methods] as const
type Name = (typeof names)[number]
const byName = <T>(f: (a: Name) => T) =>
  Object.fromEntries(names.map((a) => [a, f(a)])) as Record<Name, T>
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
function difference(a: Step[], b: Step[]) {
  const other = new Set(b.map((s) => s.id))
  return a.filter((s) => !other.has(s.id)).length
}
export const thresholds = { coverage: 0.8, moves: 4, gain: 2, winningPortfolios: 2 }
export function checks(input: {
  coverage: number
  changedFresh: number
  changedFlex: number
  net: number
  wins: number
  lead: number
  brierGain: number
  jointGain: number
  averageGain: number
}) {
  const passed = {
    coverage: input.coverage >= thresholds.coverage,
    freshMoves: input.changedFresh >= thresholds.moves,
    flexMoves: input.changedFlex >= thresholds.moves,
    gain: input.net >= thresholds.gain,
    breadth: input.wins >= thresholds.winningPortfolios,
    otherPolicies: input.lead > 0,
    brier: input.brierGain > 0,
    jointSpend: input.jointGain > 0,
    freshOrder: input.averageGain > 0,
  }
  return { passed, advance: Object.values(passed).every(Boolean) }
}
export function replay(source: Example[], batches: Batch[], signals: Signals) {
  assert.equal(batches.length, 12)
  const rows = batches.flatMap((b) => b.rows)
  const families = [...source.map((x) => x.family), ...rows.map((x) => x.family)]
  assert.equal(new Set(families).size, families.length, 'Repeated family')
  assert.equal(new Set(rows.map((r) => r.target)).size, 72, 'Repeated target')
  for (const [j, b] of batches.entries()) {
    assert.equal(b.rows.length, 6)
    for (const [k, r] of b.rows.entries()) {
      assert.equal(r.index, j * 6 + k)
      assert.equal(
        !!r.second,
        j % 3 !== 2 && r.first.status === 'rejected',
        'Missing or ineligible repair',
      )
    }
  }
  const portfolios = Array.from({ length: 4 }, (_, i) => batches.slice(3 * i, 3 * i + 3))
  const fit = fitDiagnostics(source)
  const folds = portfolios.map((g, i) => {
    const data = domain(
      portfolios.filter((_, j) => j !== i),
      signals,
    )
    const model = fit.adapt(data)
    const both = {
      length: evaluate(g, signals, model, 'length'),
      transfer: evaluate(g, signals, model, 'transfer'),
    }
    const paths = byName((a) => (a === 'transfer' || a === 'length' ? both[a].steps : trace(g, a)))
    const freshWins = g[2].rows.filter((x) => x.first.status === 'verified').length
    return {
      paths,
      both,
      freshWins,
      training: {
        portfolios: portfolios.map((_, j) => j).filter((j) => j !== i),
        direct: data.direct,
        offers: data.attempts,
        repairs: data.repairs.length,
        recovered: data.repairs.filter((x) => x.solved).length,
      },
    }
  })
  const run = (tokens?: number, ms?: number) =>
    byName((a) =>
      bill(
        folds.flatMap((f) => f.paths[a]),
        tokens,
        ms,
      ),
    )
  const totals = run()
  assert(names.every((a) => totals[a].cost.calls === 72))
  const tokens = Math.min(...names.map((a) => totals[a].cost.tokens)),
    ms = Math.min(...names.map((a) => totals[a].cost.activeMs))
  const joint = run(tokens, ms)
  const common = { tokens, ms, joint, tokenOnly: run(tokens), activeOnly: run(Infinity, ms) }
  function assess(a: Method) {
    const errors = folds.flatMap((f) => f.both[a].errors)
    const observed = errors.length,
      scored = errors.filter((x) => x.covered).length
    assert(observed > 0)
    const coverage = scored / observed
    const brier = sum(errors.map((x) => x.loss)) / observed,
      baseline = sum(errors.map((x) => x.baseline)) / observed
    const delta = folds.map((f) => bill(f.paths[a]).solved - bill(f.paths.fresh).solved)
    const averageGain = sum(
      folds.map((f) => {
        const p = bill(f.paths[a])
        return p.recovered - (p.repairs * f.freshWins) / 6
      }),
    )
    const changed = (b: Name) => sum(folds.map((f) => difference(f.paths[a], f.paths[b])))
    const evidence = {
      coverage,
      changedFresh: changed('fresh'),
      changedFlex: changed('flex'),
      net: sum(delta),
      wins: delta.filter((x) => x > 0).length,
      lead:
        totals[a].solved -
        Math.max(...policies.filter((b) => b !== 'fresh').map((b) => totals[b].solved)),
      brierGain: baseline - brier,
      jointGain: joint[a].solved - joint.fresh.solved,
      averageGain,
    }
    return {
      observed,
      scored,
      brier,
      baseline,
      delta,
      interval95: pairedInterval(delta.map((d) => d / 18)),
      evidence,
      ...checks(evidence),
    }
  }
  const transfer = assess('transfer'),
    length = assess('length')
  const trial =
    length.advance && (!transfer.advance || totals.length.solved >= totals.transfer.solved)
      ? 'length'
      : transfer.advance
        ? 'transfer'
        : null
  const detail = folds.map((f) => ({
    training: f.training,
    solved: byName((a) => bill(f.paths[a]).solved),
    choices: methods.map((method) => {
      const { repairs, extra } = f.both[method]
      return { method, repairs, extra }
    }),
  }))
  return {
    support: fit.support,
    thresholds,
    detail,
    totals,
    common,
    transfer,
    length,
    trial,
    enabled: false,
    probability: null,
    providerCalls: 0,
  }
}
