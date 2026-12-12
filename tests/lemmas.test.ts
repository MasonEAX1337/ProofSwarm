import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  closure,
  omittedClosure,
  deletionEvidence,
  compose,
  directModule,
  inspectHelper,
  proposition,
  symbolFor,
  type Lemma,
} from '../server/lemmas.ts'
import { createRun } from '../server/runner.ts'
import { finiteStep } from '../shared.ts'
import { byId } from '../server/official.ts'

const run = createRun({
  problem: 'OeisA158110.a_0',
  policy: 'adaptive',
  engine: 'proof',
  minutes: 5,
  budget: 6,
  agents: 3,
})
test('restrict helpers to plain propositions and pin both wrappers', () => {
  assert.equal(proposition('∀ n : ℕ, n + 0 = n'), '∀ n : ℕ, n + 0 = n')
  for (const text of [
    'sorry',
    '1=1) := by rfl',
    'Prop\n#check Nat',
    '(1=1',
    '(True)',
    '(by decide)',
    'let x := 2',
    '1=1 --',
  ])
    assert.throws(() => proposition(text))
  assert.throws(() => directModule({ ...run.target, goal: 'True' }))
  assert.throws(() => directModule(byId(finiteStep)!))
  assert.throws(() => compose(run, [], ['absent'], 'skip'))
  assert.match(compose(run, [], [], 'skip'), /theorem OMA.solution : type_of% @OeisA158110.a_0/)
  assert.throws(() => compose(run, [], [], 'admit'))
  const key = 'a'.repeat(64)
  const cyclic = {
    id: key,
    module: directModule(run.target),
    symbol: symbolFor('1=1'),
    statement: '1=1',
    dependencies: [key],
  } as Lemma
  assert.throws(() => closure(run.target, [cyclic], [key]), /Cyclic/)
})
test('subgoal audits bind the name, file, line, worker and full allowed axiom list', () => {
  const name = symbolFor('1=1')
  const code = 'import Mathlib\n#print axioms ' + name + '\n'
  const record = {
    fileName: 'Helper.lean',
    severity: 'information',
    pos: { line: 2, column: 0 },
    data: "'" + name + "' depends on axioms: [propext, Classical.choice]",
  }
  const inspect = (m: object, status = 0) =>
    inspectHelper(code, name, status, JSON.stringify({ ...record, ...m }))
  assert.ok(inspect({}).ok)
  assert.throws(() => inspect({ fileName: 'Other.lean' }))
  assert.throws(() => inspect({ pos: { line: 1, column: 0 } }))
  assert.throws(() => inspect({}, 137))
  assert.ok(!inspect({ data: record.data + ' and sorryAx' }).ok)
  assert.ok(!inspect({ severity: 'error', data: 'unsolved goals' }, 1).ok)
  assert.ok(!inspect({ data: "'" + name + "' depends on axioms: [sorryAx]" }).ok)
})

test('deleting a helper also removes dead descendants before measuring reuse', () => {
  const list = [
    { id: 'a', dependencies: [] },
    { id: 'b', dependencies: ['a'] },
    { id: 'c', dependencies: ['b'] },
    { id: 'd', dependencies: [] },
  ] as Lemma[]
  assert.deepEqual([...omittedClosure(list, 'a')], ['a', 'b', 'c'])
  assert.deepEqual([...omittedClosure(list, 'b')], ['b', 'c'])
  assert.deepEqual([...omittedClosure(list)], [])
})

test('reuse evidence requires an actual failed deletion mentioning a removed symbol', () => {
  const known = [
    { id: 'p', symbol: 'ps_parent', dependencies: [] },
    { id: 'c', symbol: 'ps_child', dependencies: ['p'] },
  ] as Lemma[]
  const check = (ok: boolean, log: string) => deletionEvidence(known, 'p', 'reduced', { ok, log })
  const missing = 'error: Unknown identifier `ps_child`'
  assert.equal(check(true, missing).required, false)
  assert.equal(check(false, 'error: Unknown identifier `other`').required, false)
  assert.equal(check(false, missing).required, true)
  assert.deepEqual(check(false, missing).omitted, ['p', 'c'])
})
