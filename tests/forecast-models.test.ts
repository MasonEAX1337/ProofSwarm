import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  assessForecast,
  budgetForFloor,
  portfolioGate,
  reportForecasts,
  stoppingGate,
  type ForecastRow,
} from '../server/forecast/models.ts'

const query = {
  scope: 'writer-6',
  cohort: 'known',
  boundary: 0,
  horizon: 3,
  difficulty: null,
  features: [1],
}
function row(i: number, fields: Partial<ForecastRow> = {}): ForecastRow {
  return {
    ...query,
    id: 'r' + i,
    family: 'f' + i,
    split: 'development',
    calls: 3,
    tokens: 500,
    seconds: 30,
    solved: i % 2 === 0,
    ...fields,
  }
}

// Synthetic calibration has known outcomes, not predictions of theorem performance.
function panel(n = 80) {
  return Array.from({ length: n * 2 }, (_, i) =>
    row(i, {
      features: [i % 2 === 0 ? 1 : -1],
      split: i < n ? 'development' : 'holdout',
      // Vary a few labels to exercise nondegenerate paired intervals.
      solved: (i % 2 === 0) !== (i % 21 === 0),
    }),
  )
}

test('T06 measures remaining costs separately per context and dimension, including cold setup', () => {
  const rows = [10, 20, 30, 40, 50].map((seconds, i) => row(i, { seconds, tokens: null }))
  rows.push(row(10, { split: 'holdout', seconds: 60, tokens: null }))
  const [report] = reportForecasts(rows)
  const seconds = report.costs.seconds
  assert.equal(seconds.p50, 30)
  assert.equal(seconds.p90, 50)
  assert.equal(seconds.medianAbsoluteError, 30)
  assert.equal(seconds.pinball50, 15)
  assert.equal(seconds.pinball90, 9)
  assert.equal(seconds.excess, 10)
  assert.equal(seconds.coverage, 0)
  assert.equal(seconds.gate, 'inconclusive')
  assert.equal(report.costs.tokens.p50, null)
  assert.equal(assessForecast(rows, query).costs.seconds.p50, null)
  const warmed = panel()
  assert.equal(assessForecast(warmed, query).costs.seconds.p50, 30)
  assert.equal(
    assessForecast(warmed, { ...query, scope: 'different-worker' }).costs.seconds.state,
    'unknown',
  )
  const slower = warmed.map((r) => ({ ...r, seconds: r.split === 'holdout' ? 75 : 30 }))
  assert.equal(reportForecasts(slower)[0].costs.seconds.gate, 'failed')
})

test('G1 retains the lookup unless a predeclared stratum improves held-out loss and coverage', () => {
  const rows = panel().map((r, i) => ({
    ...r,
    costStratum: i % 2 ? 'cold' : 'warm',
    seconds: i % 2 ? 90 : 10,
  }))
  const [report] = reportForecasts(rows)
  assert.equal(report.costs.seconds.method, 'stratified')
  assert.equal(report.costs.seconds.pinball50, 0)
  assert.equal(report.costs.tokens.method, 'pooled')
  assert.equal(assessForecast(rows, { ...query, costStratum: 'cold' }).costs.seconds.p90, 90)
  assert.equal(assessForecast(rows, { ...query, costStratum: 'warm' }).costs.seconds.p90, 10)
})

test('A stratified win cannot validate an inadequate pooled fallback', () => {
  const rows = panel().map((r, i) => ({
    ...r,
    costStratum: i % 20 ? 'warm' : 'cold',
    seconds: i % 20 ? 10 : 100,
  }))
  for (let i = 80; i < rows.length; i += 2) {
    rows[i].costStratum = 'cold'
    rows[i].seconds = 100
  }
  assert.equal(assessForecast(rows, { ...query, costStratum: 'cold' }).costs.seconds.p90, 100)
  assert.equal(assessForecast(rows, query).costs.seconds.p90, null)
})

test('T07 independent support never counts duplicate targets, repeated runs or censored representatives twice', () => {
  const duplicates = panel(200).map((r, i) => ({
    ...r,
    family: 'f' + (i % 2),
    split: 'development' as const,
  }))
  const [report] = reportForecasts(duplicates)
  assert.equal(report.support.development.groups, 2)
  assert.equal(report.probability.fitted, false)
  const uniform = panel().map((r) => ({ ...r, solved: false }))
  assert.equal(assessForecast(uniform, query).probability, null)
  assert.equal(assessForecast(panel(), { ...query, cohort: 'open' }).state, 'unknown')
  const copied = [...panel(), row(201, { family: 'f0', split: 'holdout' })]
  assert.throws(() => reportForecasts(copied), /split/)
  assert.throws(() => reportForecasts([row(0), row(0)]), /duplicate/i)
  assert.throws(
    () => reportForecasts([row(0), row(1, { id: 'r0', horizon: 6, split: 'holdout' })]),
    /identity/i,
  )
  const censored = [row(1, { solved: null }), row(3, { family: 'f1', solved: true })]
  assert.deepEqual(reportForecasts(censored)[0].support.development, {
    groups: 1,
    positive: 0,
    negative: 0,
    unknown: 1,
  })
})

test('Nested weighting gives each family, target within family, then repeat equal influence', () => {
  const rows = [
    row(0, { target: 'a', family: 'shared', seconds: 10 }),
    row(1, { target: 'b', family: 'shared', seconds: 80 }),
    row(2, { target: 'c', seconds: 100 }),
  ]
  for (let i = 3; i < 60; i++) rows.push(row(i, { target: 'a', family: 'shared', seconds: 10 }))
  assert.equal(reportForecasts(rows)[0].costs.seconds.p50, 90)
})

test('T07 G2 rejects a reversed association and scores abstentions without imputing unknown outcomes', () => {
  const reversed = panel().map((r) => (r.split === 'holdout' ? { ...r, solved: !r.solved } : r))
  const [report] = reportForecasts(reversed)
  assert.equal(report.probability.gate, 'failed')
  assert.ok(report.probability.brier! > report.probability.baselineBrier!)
  assert.equal(assessForecast(reversed, query).probability, null)
  const missed = panel()
  missed[80].solved = null
  missed[81].features = [20]
  const stats = reportForecasts(missed)[0].probability
  assert.equal(stats.unknown, 1)
  assert.equal(stats.observed, 79)
  assert.equal(stats.coverage, 79 / 80)
  assert.ok(stats.sensitivity![0] < stats.sensitivity![1])
  assert.notEqual(stats.scoredBrier, stats.brier)
})

test('The rating baseline is selected on grouped development data alone and handles missing ratings', () => {
  const rows = panel().map((r, i) => ({ ...r, difficulty: i % 19 ? 10 + r.features[0] : null }))
  const [a] = reportForecasts(rows)
  assert.equal(a.probability.baseline, 'difficulty')
  assert.ok(a.probability.difficultyBrier! < a.probability.frequencyBrier!)
  const [b] = reportForecasts(
    rows.map((r) => (r.split === 'development' ? r : { ...r, solved: !r.solved })),
  )
  assert.equal(b.probability.baseline, a.probability.baseline)
  assert.equal(b.probability.frequency, a.probability.frequency)
})

test('T08 deterministic odds use supported inputs at the requested boundary, with a tested floor only', () => {
  const rows = panel()
  const fit = assessForecast(rows, query)
  assert.equal(fit.state, 'validated')
  assert.ok(fit.probability! > 0.5 && fit.probability! < 1)
  assert.deepEqual(
    fit,
    assessForecast(
      rows.map((r, i) => ({ ...r, id: 'blind' + i, family: 'other' + i })),
      query,
    ),
  )
  assert.ok(fit.interval95![0] > 0.5)
  assert.equal(assessForecast(rows, { ...query, features: [50] }).probability, null)
  assert.equal(assessForecast(rows, { ...query, boundary: 1 }).state, 'unknown')
  const future = rows.map((r) => ({ ...r, horizon: 6, boundary: 1, features: [0], solved: false }))
  assert.deepEqual(assessForecast(rows.concat(future), query), fit)
  assert.equal(budgetForFloor([fit], 0.5).horizon, 3)
  assert.equal(budgetForFloor([fit], 1).reason, 'no_tested_budget_meets_floor')
  assert.throws(() => budgetForFloor([fit, { ...fit, scope: 'other' }], 0.5), /scope/)
  assert.equal(budgetForFloor([assessForecast([], query)], 0.5).reason, 'insufficient_evidence')
})

test('A cumulative model cannot put a smaller probability on a longer fixed-policy prefix', () => {
  const first = panel()
  const longer = first.map((r, i) => ({
    ...r,
    id: 'new' + i,
    horizon: 6,
    solved: r.solved || i % 10 === 1,
  }))
  const rows = first.concat(longer)
  const a = assessForecast(rows, query)
  const b = assessForecast(rows, { ...query, horizon: 6 })
  assert.ok(a.probability !== null && b.probability !== null && b.probability >= a.probability)
})

test('T12 G3 requires enough independent fully observed stop cases and protects every late success', () => {
  const stops = Array.from({ length: 60 }, (_, i) => ({
    family: 'f' + i,
    stopped: i !== 0,
    solved: i === 0,
    seconds: 100,
    tokens: 500,
    savedSeconds: i === 0 ? 0 : 30,
    savedTokens: 0,
  }))
  assert.equal(stoppingGate(stops).gate, 'passed')
  assert.equal(stoppingGate(stops.slice(0, 59)).gate, 'inconclusive')
  assert.equal(stoppingGate(stops.map((r) => ({ ...r, family: 'one' }))).gate, 'inconclusive')
  assert.equal(stoppingGate(stops.concat([{ ...stops[1], solved: true }])).gate, 'failed')
  assert.equal(stoppingGate([...stops, { ...stops[1], solved: null }]).gate, 'inconclusive')
  assert.equal(
    stoppingGate([{ ...stops[0], invariantFailed: true }, ...stops.slice(1)]).gate,
    'failed',
  )
})

test('G4 counts independent matched campaign blocks, retains the cheaper policy on a tie and rejects cap breaches', () => {
  const blocks = Array.from({ length: 30 }, (_, i) => ({
    id: 'b' + i,
    offered: 20,
    writer: 3,
    costOnly: 4,
    candidate: i % 2 === 0 ? 6 : 7,
    capViolation: false,
    unknownUsage: false,
    cohortBreach: false,
  }))
  assert.equal(portfolioGate(blocks, 30).gate, 'passed')
  assert.equal(portfolioGate(blocks.slice(0, 1), 30).gate, 'inconclusive')
  assert.equal(
    portfolioGate(
      blocks.map((r) => ({ ...r, costOnly: r.candidate })),
      30,
    ).gate,
    'failed',
  )
  assert.equal(
    portfolioGate(
      blocks.map((r) => ({ ...r, capViolation: true })),
      30,
    ).gate,
    'failed',
  )
  assert.throws(() => portfolioGate([...blocks, blocks[1]], 31), /duplicate/i)
})

test('T12 missing traces cannot be silently dropped from a passing shadow comparison', async () => {
  const { replayTraces } = await import('../benchmarks/forecast/shadow.ts')
  const cases = Array.from({ length: 61 }, (_, i) => ({
    family: 'f' + i,
    id: 'r' + i,
    scope: 'one',
    cohort: 'test',
    observed: i !== 60,
    verified: i === 0,
    tokens: 300,
    wallSeconds: 30,
    calls: 3,
    events: [1, 2, 3].map((index) => ({
      index,
      wave: index,
      role: 'goal' as const,
      outcome: 'rejected' as const,
      checked: true,
      started: 1000 * index,
      ended: 1000 * index + 300,
      script: i === 0 ? String(index) : 'same',
      diagnostic: 'same',
      tokens: 100,
      cached: 0,
      output: 10,
      modelMs: 100,
      checkerMs: 200,
    })),
    boundaries: [1, 2, 3].map((calls) => ({
      calls,
      tokens: calls * 100,
      seconds: calls * 10,
      helpers: 0,
      finalChecks: calls,
      verified: i === 0 && calls === 3,
      digest: 'test',
    })),
  }))
  assert.equal(replayTraces(cases.slice(0, -1))[0].gate, 'passed')
  assert.equal(replayTraces(cases)[0].gate, 'inconclusive')
  assert.equal(replayTraces(cases)[0].upper95, null)
})
