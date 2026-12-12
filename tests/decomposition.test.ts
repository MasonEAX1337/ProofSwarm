import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frontier, plannerSchema, splitGoal, validateGraph } from '../server/decomposition.ts'
import { byId } from '../server/official.ts'

const t = byId('OeisA158110.a_0')!
const a = { key: 'h1', statement: '∀ n : ℕ, n + 0 = n', needs: [] }
const b = { key: 'h2', statement: '∀ n : ℕ, n + 0 + 0 = n', needs: ['h1'] }
const graph = { steps: [b, a], roots: ['h2'] }
test('sort prerequisite graph and unblock dependent steps only after verification', () => {
  const g = validateGraph(graph, t, 3)
  assert.deepEqual(g.steps, [a, b])
  assert.deepEqual(frontier(g, new Map()), [a])
  assert.deepEqual(frontier(g, new Map([['h1', true]])), [b])
  assert.throws(() => validateGraph(graph, t, 2))
  for (const steps of [
    [b],
    [b, b],
    [b, { ...a, needs: ['h2'] }],
    [b, { ...a, statement: t.goal }],
    [b, { ...a, statement: '1 = 1' }],
    [{ ...b, needs: [] }, a],
    [b, { ...a, statement: 'sorry' }],
  ])
    assert.throws(() => validateGraph({ steps, roots: ['h2'] }, t, 4))
})
test('deterministically decompose simple closed propositions, defer scoped cases', () => {
  for (const op of ['∧', '↔']) {
    const plan = splitGoal({ ...t, goal: 'theorem x : 1 < 2 ' + op + ' 3 < 4' }, 3)!
    assert.equal(plan.graph.steps.length, 2)
    assert.match(plan.proof, /exact ⟨ps_[a-f0-9]+, ps_[a-f0-9]+⟩/)
  }
  for (const goal of [
    '∀ n : ℕ, n < 2 ∧ n < 3',
    '1 < 2 → 2 < 3 ∧ 3 < 4',
    '1 < 2 ∨ 3 < 4',
    '(1 < 2 ∧ 3 < 4)',
  ])
    assert.equal(splitGoal({ ...t, goal }, 3), undefined)
})
test('split outside a reviewed namespace without qualifying unrelated identifiers', () => {
  const item = { ...t, id: 'Bounds.goal', goal: 'theorem bounds : 4 ≤ k ∧ Bounds.k ≤ kk' }
  const prefix = 'namespace Bounds\nnoncomputable def k : ℕ := 6'
  const plan = splitGoal(item, 3, prefix)!
  assert.deepEqual(
    plan.graph.steps.map((s) => s.statement),
    ['4 ≤ Bounds.k', 'Bounds.k ≤ kk'],
  )
  assert.equal(splitGoal(item, 3, prefix + '\nend Bounds'), undefined)
  assert.equal(splitGoal(item, 3, 'namespace Other\ndef k : ℕ := 6'), undefined)
  assert.equal(splitGoal(item, 3, prefix + '\nnamespace Inner'), undefined)
})

test('provider schema leaves budget for planning and synthesis', () => {
  for (const n of [0, 1.5, 9, NaN]) assert.throws(() => plannerSchema(n))
  for (const n of [1, 3, 8]) {
    assert.partialDeepStrictEqual(plannerSchema(n), {
      additionalProperties: false,
      properties: { steps: { minItems: 1, maxItems: n }, roots: { minItems: 1, maxItems: n } },
    })
  }
})
