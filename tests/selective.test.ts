import assert from 'node:assert/strict'
import test from 'node:test'
import {
  selectiveNames,
  selectiveOrder,
  selectiveAssignments,
  selectiveComparison,
} from '../benchmarks/campaign/selective.ts'
import { limits } from '../benchmarks/campaign/tool-panel.ts'
test('fresh blocks rotate all three methods with unchanged limits and no carried evidence', () => {
  const targets = selectiveNames.map(([id, ns, , difficulty]) => ({
    id,
    decl: id,
    module: ns,
    goal: 'True',
    context: '',
    family: ns,
    difficulty,
  }))
  const plans = selectiveAssignments(targets, {}, ['old'], 3)
  assert.equal(new Set(plans.map((p) => p.key)).size, 9)
  for (const [i, p] of plans.entries()) {
    assert.equal(p.tools, selectiveOrder[i].tools)
    assert.deepEqual(p.limits, limits)
    assert.deepEqual(p.total, limits)
    assert.deepEqual(p.cases, [{ target: targets[Math.floor(i / 3)], cards: [] }])
    assert.deepEqual(p.excludedThreads, ['old'])
  }
  assert.throws(() => selectiveAssignments([...targets].reverse(), {}, [], 3))
  const cases = selectiveOrder.map(({ key, id, tools }) => ({
    key,
    closed: true,
    results: [{ id, reason: tools === 'parallel' ? 'reserve' : 'verified', cooperation: false }],
    calls: 1,
    tokens: 100,
    cached: 0,
    reasoning: 0,
    elapsedMs: 500,
    verifierMs: 300,
    pending: 0,
    fault: null,
  }))
  const summary = selectiveComparison(cases)
  assert.equal(summary.totals.selective.solved, 3)
  assert.equal(summary.totals.parallel.tokens, 300)
  assert.equal(summary.pairs[0].outcome, 'both')
  const only = selectiveComparison(
    cases.map((c, i) =>
      i === 1 ? { ...c, results: [{ ...c.results[0], reason: 'reserve' }] } : c,
    ),
  )
  assert.equal(only.pairs[0].outcome, 'selective_only')
  assert.throws(() => selectiveComparison(cases.slice(1)))
  assert.throws(() =>
    selectiveComparison(cases.map((r, i) => (i === 2 ? { ...r, tokens: null } : r))),
  )
})
test('two-problem scope seals only six runs and stops expansion if pairing never happened', async () => {
  const { mayExpand } = await import('../benchmarks/campaign/selective.ts')
  const targets = selectiveNames.map(([id, ns, , difficulty]) => ({
    id,
    decl: id,
    module: ns,
    goal: 'True',
    context: '',
    family: ns,
    difficulty,
  }))
  const plans = selectiveAssignments(targets, {}, [], 2)
  assert.equal(plans.length, 6)
  assert.deepEqual(
    plans.map((p) => p.key),
    selectiveOrder.slice(0, 6).map((r) => r.key),
  )
  assert(!mayExpand([]))
  assert(!mayExpand([{ launch: false, parent: 'w1' }]))
  assert(mayExpand([{ launch: true, parent: 'w1' }]))
})
