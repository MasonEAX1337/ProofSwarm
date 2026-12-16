import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sha } from '../verifier/official/pins.ts'
import { splitPlan, helper, type Target } from '../server/campaign/assembly.ts'
import {
  rejectionFeedback,
  partialProof,
  repeatedRejections,
  invalidHint,
} from '../server/campaign/ladder-recovery.ts'

const clipped = 'does not compile\n' + 'x'.repeat(6000)
const diagnostic = JSON.stringify({
  fileName: 'Helper.lean',
  severity: 'error',
  data: 'unknown tactic',
  pos: { line: 17, column: 1 },
})
const fail = async () => {
  throw Error('unexpected worker')
}
test('a clipped rejection needs a real compiler error and never becomes a proof', async () => {
  const result = await rejectionFeedback(clipped, async () => ({
    code: 1,
    worker: 'worker1',
    out: diagnostic,
  }))
  assert.match(result.log, /17.*unknown tactic/)
  assert.equal(result.probe?.worker, 'worker1')
  for (const [code, out] of [
    [1, ''],
    [0, diagnostic],
    [137, diagnostic],
    [1, diagnostic.replace('unknown tactic', 'out of memory')],
    [1, diagnostic.replace('Helper.lean', 'Unrelated.lean')],
  ] as const) {
    await assert.rejects(() =>
      rejectionFeedback(clipped, async () => ({ worker: 'worker1', code, out })),
    )
  }
  for (const log of [
    'does not compile\nbroken',
    'timeout: over 30 minutes',
    'does not compile (exit 137: killed)\n' + 'x'.repeat(6000),
  ]) {
    await assert.rejects(() => rejectionFeedback(log, fail), /checker failure/)
  }
  const normal = 'does not compile\nSubmission.lean:3:1: error: type mismatch'
  assert.equal((await rejectionFeedback(normal, fail)).log, normal)
})
test('assemble a partial reduction only from a matching twice-checked declaration', () => {
  const t: Target = {
    id: 'Test.abc',
    decl: 'Test.abc',
    goal: '1=1 ∧ 2=2',
    context: '',
    module: 'FormalConjectures.Test',
    family: 'a',
    difficulty: 1,
  }
  const s = splitPlan(t, 'exact ⟨psFact1, psFact2⟩', ['1=1', '2=2'])!
  const code = helper(t, s, 1, 'rfl')
  const a = { ok: true, worker: 'first', source: sha(code), log: 'valid' },
    b = { ...a, worker: 'next' }
  const result = partialProof(t, s, 1, code, [a, b])
  assert.match(result.code, /theorem psConditional \(psFact1 : 1=1\)/)
  assert.match(result.code, /theorem psFact2 : 2=2/)
  assert(!result.code.includes('OMA.solution'))
  assert(!result.deleted.includes('theorem psFact2'))
  assert(!result.missing.includes('(psFact1 :'))
  for (const bad of [a, { ...b, ok: false }, { ...b, source: 'other' }])
    assert.throws(() => partialProof(t, s, 1, code, [a, bad]))
  assert.throws(() => partialProof(t, s, 0, code, [a, b]))
  assert.throws(() => partialProof(t, s, 1, code + ' ', [a, b]))
})
test('repeat detector respects session boundaries and provides distinct format guidance', () => {
  assert.deepEqual(
    repeatedRejections([
      { session: 'a', source: 'same' },
      { session: 'b', source: 'same' },
      { session: 'a', source: 'same' },
      { session: 'a', source: 'same' },
    ]),
    [2, 3],
  )
  assert.match(invalidHint('control'), /invisible/)
  assert.match(invalidHint('comment'), /comments/)
})
