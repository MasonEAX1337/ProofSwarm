import { test } from 'node:test'
import assert from 'node:assert/strict'
import { category, summarize } from '../benchmarks/study/diagnostics.ts'

test('classify the first error or inspector reason without treating warnings as failures', () => {
  const why = (log: string) => category({ result: 'rejected', log })
  assert.equal(
    why('uses forbidden axioms: sorryAx\nsource: error: unsolved goals'),
    'unfinishedDependency',
  )
  assert.equal(
    why('source: warning: timeout\ns: error: Unknown constant\ns: error: unsolved goals'),
    'unknownName',
  )
  assert.equal(why('s: error: (deterministic) timeout at whnf'), 'heartbeats')
  assert.equal(why('does not compile\ns: error: unsolved goals'), 'unsolvedGoals')
  assert.equal(
    category({ result: 'malformed', log: 'Only plain Lean tactics are accepted.' }),
    'plainTacticFilter',
  )
  assert.equal(category({ result: 'accepted', log: 'unrelated sorryAx' }), 'accepted')
})

test('separate repeats in visible history from same-wave and private duplicates within each run', () => {
  const run = { type: 'run', row: { policy: 'independent' } }
  const event = (index: number, sourceHash: string, history: number[]) => ({
    type: 'slot',
    wave: index > 3 ? 2 : 1,
    slot: { index, history, sourceHash, result: 'rejected', tokens: 10, log: 'private' },
  })
  const raw = [
    run,
    event(1, 'a', []),
    event(2, 'a', []),
    event(3, 'b', []),
    event(4, 'a', [1]),
    event(5, 'b', [2]),
    event(6, 'b', [3]),
    run,
    event(1, 'a', []),
  ]
    .map((e) => JSON.stringify(e))
    .join('\n')
  const data = summarize(raw)
  assert.deepEqual(data.totals.repeats, { inHistory: 2, sameWave: 1, hiddenEarlier: 1 })
  assert.equal(data.totals.withHistory, 3)
  assert.equal(data.totals.tokens, 70)
  assert.equal(data.totals.reachedLean, 7)
  assert.deepEqual(data.totals, data.byPolicy.independent)
  assert.ok(!JSON.stringify(data).includes('private'))
})
