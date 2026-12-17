import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sha } from '../verifier/official/pins.ts'
import { direct, splitPlan } from '../server/campaign/assembly.ts'
import { soloFirst } from '../server/campaign/solo-first.ts'
import { diagnose, findWitness, probe, type Branch } from '../server/campaign/counterexamples.ts'
import { adaptiveWitness } from '../server/campaign/counterexample-search.ts'
import { strategy, inferenceKey } from '../server/campaign/strategy.ts'
import { alternatives, remember, verifyConstruction } from '../server/campaign/exploration.ts'

const t = { ...soloFirst.target, family: 'fixture' }
const chain: Branch = {
  line: 8,
  vars: ['x', 'y', 'z'],
  premises: [
    ['prime', 'x'],
    ['prime', 'y'],
    ['prime', 'z'],
    ['lt', 701, 'x'],
    ['lt', 'x', 'y'],
    ['lt', 'y', 'z'],
    ['le', ['mul', 4, 'y'], ['mul', 6, 'x']],
    ['not', ['lt', ['mul', 3, 'y'], ['mul', 2, 'z']]],
    ['le', ['mul', 2, 'x'], 'z'],
  ],
  goal: 'False',
}
test('derive feasible intervals from branch constraints, keeping the legacy search frozen', () => {
  assert.equal(findWitness(chain).status, 'no_witness')
  const r = adaptiveWitness(chain)
  assert.equal(r.status, 'found')
  const [x, y, z] = r.values
  assert(x > 701 && x < y && y < z && 4 * y <= 6 * x && 2 * z <= 3 * y && 2 * x <= z)
  assert.equal(adaptiveWitness(chain, 1).status, 'budget')
  const shifted: Branch = {
    line: 2,
    vars: ['k', 'p'],
    premises: [
      ['eq', 'k', ['max', 2, 31000]],
      ['prime', 'p'],
      ['lt', ['mul', 2, 'k'], 'p'],
    ],
    goal: 'False',
  }
  const s = adaptiveWitness(shifted)
  assert.equal(s.status, 'found')
  assert(s.values[1] > 62000 && s.nodes < 40)
})
test('bullet coordinates match only exact located rejections in adaptive mode', () => {
  const code = direct(t, 'by_cases h : True\n· omega\n· omega')
  const v = {
    source: sha(code),
    worker: 'old',
    ok: false,
    log: 'Line 6, column 4: omega could not prove the goal:',
  }
  assert.equal(probe(t, code, v), null)
  assert(probe(t, code, v, 'adaptive')?.code.includes('· ps_slice; omega'))
  assert.equal(
    probe(t, code, { ...v, log: v.log.replace('column 4', 'column 3') }, 'adaptive'),
    null,
  )
})
test('identify repeated ratio arguments under name, order, threshold and coefficient changes', () => {
  const other: Branch = {
    line: 19,
    vars: ['c', 'b', 'a'],
    premises: [
      ['le', ['mul', 2, 'c'], ['mul', 3, 'b']],
      ['lt', 'b', 'c'],
      ['lt', 7, 'a'],
      ['le', ['mul', 2, 'b'], ['mul', 3, 'a']],
      ['lt', 'a', 'b'],
      ['prime', 'a'],
      ['prime', 'b'],
      ['prime', 'c'],
    ],
    goal: 'False',
  }
  assert(strategy(chain))
  assert.equal(strategy(chain), strategy(other))
  assert.notEqual(
    strategy(chain),
    strategy({ ...other, premises: [...other.premises, ['le', ['mul', 5, 'b'], ['mul', 6, 'a']]] }),
  )
  assert.equal(strategy({ ...other, premises: other.premises.slice(0, -1) }), null)
})
test('generate distinct conditional reductions for supported prime intervals, without changing the original', () => {
  const task = '∀ u : ℕ, ∃ v w : ℕ, Nat.Prime v ∧ Nat.Prime w ∧ u < v ∧ 5 * v < 3 * w ∧ w < 2 * v'
  const parent = splitPlan(t, 'exact psFact1', [task])!
  const routes = alternatives(t, parent)
  assert.deepEqual(
    routes.map((r) => r.kind),
    ['counting', 'factor'],
  )
  for (const r of routes) {
    assert.equal(r.split.target, parent.target)
    assert(r.split.proof.includes(task))
    assert(!r.split.proof.includes('exists_prime_lt_and_le_two_mul'))
    assert.deepEqual(splitPlan(t, r.split.proof, r.split.facts), r.split)
  }
  assert.match(routes[0].split.facts[0], /primeCounting/)
  assert.match(routes[1].split.facts[0], /choose/)
  assert.deepEqual(alternatives(t, splitPlan(t, 'exact psFact1', ['2 + 2 = 4'])!), [])
})

test('recognize the same failed linear implication after a contradiction rewrite but keep stronger premises distinct', () => {
  const a: Branch = {
    line: 4,
    vars: ['m', 'n'],
    premises: [
      ['lt', 'm', 'n'],
      ['prime', 'n'],
    ],
    goal: ['lt', ['mul', 3, 'm'], ['mul', 2, 'n']],
  }
  const b: Branch = {
    line: 9,
    vars: ['y', 'x'],
    premises: [
      ['le', ['mul', 4, 'y'], ['mul', 6, 'x']],
      ['prime', 'y'],
      ['le', ['add', 'x', 1], 'y'],
    ],
    goal: 'False',
  }
  assert(inferenceKey(a))
  assert.equal(inferenceKey(a), inferenceKey(b))
  assert.notEqual(
    inferenceKey({ ...b, premises: [...b.premises, ['lt', 5, 'y']] }),
    inferenceKey(a),
  )
  assert.equal(inferenceKey({ ...b, omitted: 1 }), null)
  assert.equal(inferenceKey({ ...b, goal: ['lt', ['mul', 'x', 'y'], 3] }), null)
})
test('only distinct sources in the same role and task trigger exploration', () => {
  const prior = new Map<string, string>()
  const keys = [strategy(chain)!]
  assert.equal(remember(prior, 'left', 'A', keys).length, 0)
  assert.equal(remember(prior, 'left', 'A', keys).length, 0)
  assert.equal(remember(prior, 'right', 'B', keys).length, 0)
  assert.deepEqual(remember(prior, 'left', 'C', keys), [{ key: keys[0], parent: 'A' }])
})

test('partial arithmetic evidence is labeled and needs fresh independent Lean confirmation', async () => {
  const code = direct(t, 'intro x\nomega')
  const q = probe(
    t,
    code,
    {
      source: sha(code),
      worker: 'w',
      log: 'Line 6, column 2: omega could not prove the goal:',
      ok: false,
    },
    'adaptive',
  )!
  let n = 0
  const d = await diagnose(t, q, async (x) => {
    n++
    return {
      ok: x.kind === 'helper',
      source: sha(x.code),
      log: 'checked',
      worker: String(n),
      branches: [{ ...chain, line: 6, omitted: 1 }],
    }
  })
  assert.equal(n, 3)
  assert.equal(d.action, 'projection')
  assert.match(d.feedback, /Omitted hypotheses/)
  assert.doesNotMatch(d.feedback, /satisfies the local hypotheses/)
  assert.deepEqual(d.patterns, [strategy(chain)])
})
test('unqualified construction is withheld even if the first conditional compiles', async () => {
  const task = '∀ u : ℕ, ∃ v w : ℕ, Nat.Prime v ∧ Nat.Prime w ∧ u < v ∧ 5 * v < 3 * w ∧ w < 2 * v'
  const [route] = alternatives(t, splitPlan(t, 'exact psFact1', [task])!)
  let i = 0
  const result = await verifyConstruction(t, route, async (q) => ({
    ok: true,
    log: 'checked',
    source: sha(q.code),
    worker: String(++i),
  }))
  assert.equal(result, null)
  assert.equal(i, 2)
})

test('a missing omission count cannot become complete evidence and an empty projection is silent', async () => {
  const code = direct(t, 'intro x\nomega')
  const q = probe(
    t,
    code,
    {
      source: sha(code),
      worker: 'w',
      log: 'Line 6, column 2: omega could not prove the goal:',
      ok: false,
    },
    'adaptive',
  )!
  for (const branch of [
    { ...chain, line: 6 },
    { line: 6, omitted: 1, vars: ['x'], premises: [], goal: 'False' },
  ]) {
    let n = 0
    const result = await diagnose(t, q, async (x) => ({
      ok: x.kind === 'helper',
      log: '',
      worker: String(++n),
      source: sha(x.code),
      branches: [branch],
    }))
    assert.equal(n, 1)
    assert.equal(result.action, 'abstain')
  }
})

test('grouping the same prime assumptions keeps the pattern, disjunction does not', () => {
  const [p, q, ...rest] = chain.premises
  assert.equal(strategy({ ...chain, premises: [['and', p, q], ...rest] }), strategy(chain))
  assert.equal(strategy({ ...chain, premises: [['or', p, q], ...rest] }), null)
})

test('a prime beyond the search ceiling, contradictory bounds and nonlinear filters never fabricate an assignment', () => {
  assert.equal(
    adaptiveWitness({ ...chain, premises: [...chain.premises, ['lt', 99999, 'z']] }).status,
    'no_witness',
  )
  assert.equal(
    adaptiveWitness({ ...chain, premises: [...chain.premises, ['le', 'y', 'x']] }).status,
    'no_witness',
  )
  const branch: Branch = {
    line: 10,
    vars: ['n'],
    premises: [
      ['le', 'n', 50],
      ['eq', ['mul', 'n', 'n'], 144],
    ],
    goal: ['ne', 'n', 12],
  }
  const r = adaptiveWitness(branch)
  assert.equal(r.status, 'found')
  assert.deepEqual(r.values, [12])
})
