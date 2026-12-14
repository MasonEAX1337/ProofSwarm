import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diagnostic, fitDiagnostics, type Signal } from '../server/forecast/repair-choice.ts'
import { allocate, type Batch } from '../benchmarks/minif2f/adaptive.ts'
import { checks, replay, training } from '../benchmarks/minif2f/diagnostic-choice.ts'
import { cost } from '../benchmarks/minif2f/budget-study.ts'
import type { Attempt } from '../benchmarks/minif2f/difficulty-evidence.ts'

const short = diagnostic('Unknown identifier x')
const long = diagnostic('unsolved goals\n' + 'context\n⊢ True\n'.repeat(4))
const source = Array.from({ length: 24 }, (_, i) => ({
  family: 'source-' + i,
  signal: i % 2 ? short : long,
  solved: !!(i % 2),
}))
function fixture() {
  const batches: Batch[] = [],
    logs = new Map<string, Signal>()
  function attempt(win: boolean): Attempt {
    return {
      status: win ? 'verified' : 'rejected',
      route: 'complete',
      cost: { ...cost(), calls: 1, tokens: 100, activeMs: 50 },
      lines: 1,
      issue: null,
    }
  }
  for (let b = 0; b < 12; b++) {
    const rows = Array.from({ length: 6 }, (_, k) => {
      const index = 6 * b + k,
        target = 't' + index
      const fresh = b % 3 === 2
      const first = attempt(fresh && k === 0)
      const second = fresh ? null : attempt(k === 5)
      if (!fresh) logs.set(target, k === 5 ? short : long)
      return { index, target, family: 'family' + index, band: 'book', first, second }
    })
    batches.push({
      rows,
      picks: allocate(
        rows,
        batches.map((x) => x.picks),
      ),
    })
  }
  return { batches, logs }
}
test('extract structural Lean signals and reject hidden fields and invalid inputs', () => {
  assert.deepEqual(short, { size: 20, goals: 0, reference: true })
  assert.equal(long.goals, 3)
  assert.equal(diagnostic('Application type mismatch').reference, true)
  assert.throws(() => diagnostic(''))
  assert.throws(() => diagnostic('x'.repeat(4001)))
  const f = fitDiagnostics(source)
  assert(f.support.fit && !f.enabled)
  const d = { attempts: 12, direct: 1, repairs: [{ ...source[1], family: 'other' }] }
  const m = f.adapt(d)
  assert.throws(() => m.propose('transfer', [{ ...short, ...{ solved: true } }], 1))
  assert.throws(() => m.propose('transfer', [short], 7))
  assert.throws(() => fitDiagnostics([...source, source[0]]))
  assert.throws(() => f.adapt({ ...d, repairs: [source[0]] }))
  assert.deepEqual(m.propose('transfer', [long, short, short], 1).selected, [1])
  assert.deepEqual(m.propose('transfer', [short], 0).selected, [])
  assert.deepEqual(m.propose('length', [long], 1), { selected: [], scores: [null] })
  assert.deepEqual(m.propose('transfer', [{ ...long, size: 4000 }], 1), {
    selected: [],
    scores: [null],
  })
  assert.deepEqual(
    fitDiagnostics(source.slice(0, 18)).adapt(d).propose('transfer', [short], 1).selected,
    [],
  )
  const tied = f.adapt({
    attempts: 4,
    direct: 2,
    repairs: [
      { family: 'un', signal: short, solved: true },
      { family: 'deux', signal: short, solved: false },
    ],
  })
  assert.deepEqual(tied.propose('length', [short], 1), { selected: [], scores: [0.5] })
})
test('evaluate a useful policy and reproduce exact budgets without spending any calls', () => {
  const { batches, logs } = fixture()
  const r = replay(source, batches, logs)
  assert.equal(r.providerCalls, 0)
  assert.equal(r.enabled, false)
  assert.equal(r.probability, null)
  for (const v of Object.values(r.totals))
    assert.deepEqual([v.cost.calls, v.cost.tokens, v.cost.activeMs], [72, 7200, 3600])
  assert.equal(r.totals.fresh.solved, 4)
  assert.equal(r.totals.flex.solved, 4)
  assert.equal(r.totals.transfer.solved, 12)
  assert.equal(r.totals.length.solved, 12)
  assert.equal(r.transfer.advance, true)
  assert.equal(r.trial, 'length')
  assert.equal(r.transfer.interval95, null)
  assert.deepEqual(r.detail[0].choices[0].repairs, [[5], [11]])
  // A strong raw solve count is insufficient if these repairs eat the shared budget.
  for (const r of batches[0].rows) r.second!.cost.tokens = 10000
  const expensive = replay(source, batches, logs)
  assert.equal(expensive.trial, null)
  assert.equal(expensive.transfer.passed.jointSpend, false)
})
test('changing held-out labels, costs, identifiers and fresh outcomes cannot change held-out decisions', () => {
  const { batches, logs } = fixture()
  const r = replay(source, batches, logs)
  for (const [k, b] of batches.slice(0, 3).entries())
    for (const x of b.rows) {
      const v = k === 2 ? x.first : x.second!
      v.status = v.status === 'verified' ? 'rejected' : 'verified'
      v.cost.tokens += 900
      x.family = 'renamed_' + x.index
      if (logs.has(x.target)) logs.set('renamed_' + x.target, logs.get(x.target)!)
      x.target = 'renamed_' + x.target
    }
  const s = replay(source, batches, logs)
  assert.deepEqual(r.detail[0].choices, s.detail[0].choices)
  assert.notDeepEqual(r.detail[0].solved, s.detail[0].solved)
  const before = s.detail[0].choices.map((c) => c.repairs[0])
  for (const x of batches[1].rows) logs.set(x.target, short)
  assert.deepEqual(
    replay(source, batches, logs).detail[0].choices.map((c) => c.repairs[0]),
    before,
  )
})
test('quarantine incomplete history and fail closed on missing, repeated or censored evaluation families', () => {
  const { batches, logs } = fixture()
  const x = batches[0].rows[0]
  x.second!.status = 'expired'
  assert.deepEqual(training([x], logs), { kept: [], excluded: { expired: 1 } })
  assert.throws(() => replay(source, batches, logs))
  x.second = null
  assert.throws(() => replay(source, batches, logs))
  x.second = batches[0].rows[1].second
  logs.delete(x.target)
  assert.throws(() => replay(source, batches, logs))
  logs.set(x.target, short)
  x.family = source[0].family
  assert.throws(() => replay(source, batches, logs), /Repeated family/)
})
test('minimum gains, coverage, distinct decisions, matched spend and robustness all bind', () => {
  const good = {
    coverage: 0.8,
    changedFresh: 4,
    changedFlex: 4,
    net: 2,
    wins: 2,
    lead: 1,
    brierGain: 0.01,
    jointGain: 1,
    averageGain: 0.1,
  }
  assert(checks(good).advance)
  for (const key of Object.keys(good)) assert(!checks({ ...good, [key]: 0 }).advance)
})
