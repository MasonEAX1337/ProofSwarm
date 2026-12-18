import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatSchema } from '../benchmarks/minif2f/threads.ts'
import { partialSubmission, localSteps } from '../server/campaign/partial-upper.ts'
import type { Target } from '../server/campaign/assembly.ts'
const t: Target = {
  id: 'Demo.goal',
  decl: 'Demo.goal',
  module: 'Demo',
  context: '',
  difficulty: 0,
  family: 'fixture',
  goal: '∀ n : ℕ, n ≤ n + 2',
}
test('null is the only abstention marker and restricted tactics remain invalid', () => {
  const schema = formatSchema('partial')
  assert.deepEqual(schema.properties.proof, {
    anyOf: [formatSchema('tactics').properties.proof, { type: 'null' }],
  })
  assert.deepEqual(partialSubmission(JSON.stringify({ proof: null, note: 'private' })), {
    ok: false,
    reason: 'abstained',
  })
  for (const p of [
    { proof: 'sorry', note: '' },
    { proof: null, note: '', extra: 1 },
    { proof: 'skip', note: '' },
    { proof: null },
    { proof: null, note: 'x'.repeat(1001) },
    { proof: 'by\n  sorry', note: '' },
    { proof: 'I have no Lean proof', note: '' },
  ]) {
    const r = partialSubmission(JSON.stringify(p))
    assert(!r.ok && r.reason !== 'abstained')
  }
  assert(partialSubmission(JSON.stringify({ proof: 'intro n', note: '' })).ok)
})
test('only top-level independent steps can become obligations', () => {
  const good = 'have firstStep : ∀ n : ℕ,\n    n < n + 1 := by\n  intro n\n  omega\n'
  const use = 'intro n\nexact finish (firstStep n)'
  assert.equal(localSteps(t, good + use)?.length, 1)
  for (const s of [
    good + good + use,
    good + 'exact unused',
    good.replace('n < n + 1', 'n ≤ n + 2') + use,
    good.replace('n < n + 1', 'False') + use,
    good +
      'have nextStep : ∀ n : ℕ, n ≤ n + 3 := by\n  exact useIt firstStep\nexact assemble firstStep nextStep',
    'intro n\n  ' + good.trimEnd().replaceAll('\n', '\n  ') + '\n' + use,
  ])
    assert(!localSteps(t, s)?.length, s)
})
