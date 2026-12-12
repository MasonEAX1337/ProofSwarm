import { test } from 'node:test'
import assert from 'node:assert/strict'
import { breakdown } from '../benchmarks/team/breakdown.ts'

test('count all proposals separately from checked proofs, including invalid and failed runs', () => {
  const report = breakdown([
    [
      { key: 'plan', role: 'Planner', outcome: 'planned', tokens: 5 },
      { key: 'h1', role: 'Prover', outcome: 'failed', tokens: 10, proof: 'skip' },
      { key: 'h1', role: 'Repairer', outcome: 'newLemma', tokens: 20, proof: 'rfl' },
      { key: 'goal', role: 'Synthesizer', outcome: 'invalid', tokens: 11 },
      { key: 'goal', role: 'Synthesizer', outcome: 'failed', tokens: 15, proof: 'skip' },
    ],
    [{ key: 'plan', role: 'Planner', outcome: 'invalid', tokens: 12 }],
    [{ key: 'goal', role: 'Explorer', outcome: 'goal', tokens: 5, proof: 'rfl' }],
  ])
  assert.deepEqual(report.groups.helper, {
    calls: 2,
    tokens: 30,
    checked: 2,
    successes: 1,
    repairs: 1,
    invalid: 0,
    duplicates: 0,
  })
  assert.equal(report.groups.planning.successes, 1)
  assert.equal(report.groups.final.calls, 3)
  assert.equal(report.groups.final.checked, 2)
  assert.equal(report.groups.final.successes, 1)
  assert.equal(report.runsWithNewHelper, 1)
  assert.equal(report.checkedFinalsAfterNewHelper, 1)
  assert.equal(report.runsWithoutFinalCheck, 1)
})
