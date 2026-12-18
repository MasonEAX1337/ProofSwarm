import { test } from 'node:test'
import assert from 'node:assert/strict'
import { submission, reserveSeconds, workerBudget, erdos } from '../server/campaign/erdos358.ts'
import { researchSubmission } from '../server/proofs.ts'
import { unoffered } from '../server/campaign/ladder-targets.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { hash } from '../server/campaign/manifest.ts'

const encode = (proof: string) => JSON.stringify({ proof, note: '' })

test('format recovery is deterministic and rechecks the exact tactic payload', () => {
  const plain = 'constructor\n  · trivial\n  · trivial'
  assert.deepEqual(submission(encode(plain)), researchSubmission(encode(plain)))
  const result = submission(encode('by\n  constructor\n  \t· trivial\n  \t· trivial'))
  assert(result.ok)
  assert.equal(result.tactic, plain)
  assert.equal(result.normalized, true)
  assert.equal(submission(encode('by_contra h')).ok, true)
  for (const raw of [
    'by\n  sorry',
    'by\n  set_option maxHeartbeats 0 in\n  exact answer',
    'by\n  rfl\nend',
    'by\n  skip',
    'exact\u200bsecret',
    'native_decide',
    'by\n  trivial\ntrivial',
    'by\n  exact?',
    'intro x -- secret',
  ]) {
    assert(!submission(encode(raw)).ok, raw)
  }
  assert(!submission('not json').ok)
})
test('forbidden commands get a precise private repair location without retaining the rejected script', () => {
  const bad = submission(encode('intro x\n  open scoped secret'))
  assert(!bad.ok)
  assert.equal(bad.reason, 'command')
  assert.equal(bad.restriction, 'scope')
  assert.equal(bad.line, 2)
  assert(!JSON.stringify(bad).includes('secret'))
})
test('cold worker budget includes any diagnostic and dispatch protects serial replay', () => {
  assert.equal(workerBudget(0), 360000)
  assert.equal(workerBudget(214000), 146000)
  assert.throws(() => workerBudget(360000))
  assert.throws(() => workerBudget(-1))
  assert.equal(reserveSeconds('direct', 1), 3000)
  assert.equal(reserveSeconds('direct', 2), 4060)
  assert.equal(reserveSeconds('planner', 1), 3000)
  assert.equal(reserveSeconds('helper', 2), 5200)
  assert.equal(reserveSeconds('helper', 1), 4440)
  assert.throws(() => reserveSeconds('direct', 3))
})
test('only an unoffered third target matches the previous receipt', () => {
  const db = new BudgetLedger(':memory:')
  const t = {
    id: erdos.id,
    goal: erdos.goal,
    family: 'family-358',
    module: 'module',
    decl: erdos.id,
    difficulty: 20,
    context: '',
  }
  const plan = { targets: [{}, {}, t] }
  const begin = db.record('lts-01', 'block', { plan, scope: hash(plan) })
  const receipt = { ledger: db.record('lts-01', 'prior', { stop: 'halted' }), manifest: hash(plan) }
  assert.equal(unoffered(db.events('lts-01'), receipt, t, 2), begin)
  assert.throws(() => unoffered(db.events('lts-01'), receipt, t))
  db.record('lts-01', 'prior', { target: t.id })
  receipt.ledger = db.record('lts-01', 'prior', { stop: 'halted' })
  assert.throws(() => unoffered(db.events('lts-01'), receipt, t, 2))
  db.close()
})

test('exhausting Lean computation cannot masquerade as a reduced error count', async () => {
  const { errorCount } = await import('../server/campaign/call-allocation.ts')
  const log =
    'does not compile\nOMASubmission_9.lean:3:1: error: (deterministic) timeout at isDefEq, maximum number of heartbeats has been reached'
  assert.equal(errorCount(log, true), undefined)
  assert.equal(errorCount(log), 1)
})

test('first-line command rejections distinguish fixed triggers without retaining arbitrary text', () => {
  for (const [proof, trigger] of [
    ['I cannot provide a Lean proof of secret', 'lean'],
    ['do secret', 'do'],
    ['end secret', 'end'],
    ['have partial := secret', 'partial'],
    ['trace_secret', 'diagnostic'],
    ['eval_secret', 'diagnostic'],
    ['run_secret', 'other'],
    ['exact Polynomial.eval_add secret\n  LOCAL secret', 'local'],
  ]) {
    const text = JSON.stringify({ proof, note: 'sensitive' })
    const prior = researchSubmission(text)
    assert.deepEqual(prior, { ok: false, reason: 'command', restriction: 'restricted' })
    const bad = submission(text)
    assert.deepEqual(bad, { ...prior, line: proof.split('\n').length, trigger })
    assert(!/secret|sensitive/.test(JSON.stringify(bad)))
  }
  assert.equal(submission(encode('exact Polynomial.eval_add')).ok, true)
})
