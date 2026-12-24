import test from 'node:test'
import assert from 'node:assert/strict'
import { assignments, names, limits, comparison, order } from '../benchmarks/campaign/tool-panel.ts'
const targets = names.map(([id, ns, , difficulty]) => ({
  id,
  decl: id,
  module: ns,
  goal: 'True',
  context: '',
  family: ns,
  difficulty,
}))
test('rotate order across problems, pin equal caps and reject substituted panels', () => {
  const plans = assignments(targets, {}, [], 3)
  assert.equal(new Set(plans.map((p) => p.key)).size, 9)
  for (let i = 0; i < 3; i++) {
    const block = plans.slice(i * 3, i * 3 + 3)
    assert.equal(new Set(block.map((p) => p.tools)).size, 3)
    assert.equal(new Set(plans.filter((_, j) => j % 3 === i).map((p) => p.tools)).size, 3)
    for (const plan of block) {
      assert.deepEqual(plan.cases, [{ target: targets[i], cards: [] }])
      assert.deepEqual(plan.limits, limits)
      assert.deepEqual(plan.total, limits)
    }
  }
  assert.throws(() => assignments([...targets].reverse(), {}, [], 3))
  assert.throws(() => assignments(targets, {}, [], 2))
  assert.deepEqual(assignments(targets, {}, [], 1), plans.slice(0, 3))
})
test('the comparison includes losses and rejects partial, mismatched and unmetered blocks', () => {
  const rows = order.slice(0, 3).map(({ key, id }, i) => ({
    key,
    closed: true,
    results: [{ id, reason: i === 1 ? 'verified' : 'reserve', cooperation: false }],
    tokens: 100 + i,
    cached: 1,
    reasoning: 2,
    elapsedMs: 100,
    verifierMs: 3,
    calls: 2,
    pending: 0,
    fault: null,
  }))
  const c = comparison(rows)
  assert.equal(c.totals.director.solved, 0)
  assert.equal(c.totals.director.tokens, 100)
  assert.equal(c.totals.solo.solved, 1)
  assert.equal(c.pairs[0].outcome, 'solo_only')
  assert.throws(() => comparison(rows.slice(0, 2)))
  assert.throws(() => comparison([...rows].reverse()))
  assert.throws(() => comparison([{ ...rows[0], tokens: null }, ...rows.slice(1)]))
})

test('only unspent solo balance continues and all previous charges survive', async () => {
  const { remaining, combine } = await import('../benchmarks/campaign/tool-balance.ts')
  const old = {
    calls: 4,
    tokens: 92833,
    elapsedMs: 596046,
    reasoning: 20760,
    cached: 46473,
    verifierMs: 90332,
    tools: { executed: 2, elapsedMs: 3360, data: 1, empty: 1, failed: 0, format: 0, limit: 0 },
    unknown: 0,
    pending: 0,
  }
  assert.deepEqual(remaining(old), { calls: 4, seconds: 6603, tokens: 427167 })
  assert.throws(() => remaining({ ...old, tokens: null }))
  assert.throws(() => remaining({ ...old, pending: 1 }))
  const merged = combine(old, {
    ...old,
    calls: 3,
    elapsedMs: 1000,
    tokens: 60000,
    tools: undefined,
  })
  assert.equal(merged.calls, 7)
  assert.equal(merged.tokens, 152833)
  assert.equal(merged.elapsedMs, 597046)
  assert.equal(merged.tools?.executed, 2)
  assert.throws(() => combine(old, { ...old, calls: 5 }))
})
test('two interruption debits do not renew a call, its time or its tokens', async () => {
  const { remaining, combine } = await import('../benchmarks/campaign/tool-balance.ts')
  const first = {
    calls: 4,
    tokens: 92833,
    elapsedMs: 596046,
    reasoning: 20760,
    cached: 46473,
    verifierMs: 90332,
    unknown: 0,
    pending: 0,
  }
  const next = {
    ...first,
    calls: 1,
    tokens: 18553,
    elapsedMs: 475346,
    reasoning: 3624,
    cached: 7424,
    verifierMs: 360527,
  }
  const sum = combine(first, next)
  assert.deepEqual(remaining(sum), { calls: 3, tokens: 408614, seconds: 6127 })
  assert.equal(sum.elapsedMs, 1071392)
  assert.equal(sum.verifierMs, 450859)
})

test('the final block is restricted to original unopened keys after an exhausted, fully metered block', async () => {
  const { unopenedBlock } = await import('../benchmarks/campaign/tool-finish.ts')
  const { afterTimeout } = await import('../benchmarks/campaign/tool-balance.ts')
  const plans = assignments(targets, {}, [], 3)
    .slice(3)
    .map((p, i) => ({ ...p, key: afterTimeout[i].key }))
  const closed = {
    closed: true,
    unknown: 0,
    pending: 0,
    calls: 8,
    tokens: 100,
    fault: null,
    ledger: 'a',
    elapsedMs: 1000,
  }
  const stopped = { ...closed, closed: false, fault: 'verifier_unavailable' }
  const blank = { ...closed, closed: false, ledger: undefined, calls: 0, tokens: 0, elapsedMs: 0 }
  const rows = [closed, closed, stopped, blank, blank, blank].map((r, i) => ({
    ...r,
    key: plans[i].key,
  }))
  assert.deepEqual(unopenedBlock(plans, rows), plans.slice(3))
  for (const [i, patch] of [
    [2, { calls: 7 }],
    [1, { tokens: limits.tokens + 1 }],
    [2, { elapsedMs: limits.seconds * 1000 + 1 }],
    [2, { closed: true }],
    [2, { tokens: null }],
    [2, { unknown: 1 }],
    [2, { pending: 1 }],
    [3, { ledger: 'opened' }],
    [5, { calls: 1 }],
    [3, { key: 'other' }],
    [0, { fault: 'error' }],
  ] as const) {
    assert.throws(() =>
      unopenedBlock(
        plans,
        rows.map((r, j) => (j === i ? { ...r, ...patch } : r)),
      ),
    )
  }
  assert.throws(() => unopenedBlock([...plans].reverse(), rows))
  const expanded = structuredClone(plans)
  expanded[4].limits = { ...limits, calls: 9 }
  assert.throws(() => unopenedBlock(expanded, rows))
  assert.throws(() => unopenedBlock(plans, rows.slice(0, 5)))
})
