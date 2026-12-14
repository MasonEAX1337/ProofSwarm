import { test } from 'node:test'
import assert from 'node:assert/strict'
import { proofnetTask, project } from '../benchmarks/minif2f/proofnet.ts'
import { conflict } from '../benchmarks/minif2f/panel.ts'
import { candidate } from '../benchmarks/minif2f/verify.ts'
import { ratedPrompt } from '../benchmarks/minif2f/difficulty-study.ts'

const item = {
  index: 5,
  name: 'Artin_exercise_1_2_3a',
  textbook: 'Artin',
  hasHelper: false,
  header: 'import Mathlib\n\nopen Function\nopen scoped BigOperators',
  formal_stmt: 'theorem Artin_exercise_1_2_3a {X : Type*} (x : X) : x = x := by\n  sorry',
}
test('project only standalone exercise headers and hide all dataset metadata from the writer', () => {
  const line = JSON.stringify({
    ...item,
    helper: '',
    formal_proof: 'sensitive',
    informal_stmt: 'sensitive',
    informal_proof: 'sensitive',
  })
  assert(!project(line).includes('sensitive'))
  const t = proofnetTask(JSON.parse(project(line)))!
  assert.equal(t.statement, '{X : Type*} (x : X) : x = x')
  assert.equal(t.stratum, 'proofnet')
  assert.deepEqual(t.opens, ['open Function', 'open scoped BigOperators'])
  for (const text of [ratedPrompt(t), candidate(t, { kind: 'direct', proof: 'rfl' })]) {
    assert(!/Artin|proofnet|sensitive/.test(text))
    assert(text.includes('open scoped BigOperators') && text.includes(t.statement))
  }
  const other = proofnetTask({
    ...item,
    index: 12,
    name: item.name + '2',
    formal_stmt: item.formal_stmt.replace('3a', '3a2').replace('x = x', 'x ≠ x → False'),
  })!
  assert.equal(t.family, other.family)
  assert(conflict(t, other))
})
test('reject prior contest material, supplied proofs, helpers, directives, and mismatched declarations', () => {
  for (const change of [
    { hasHelper: true },
    { textbook: 'Putnam' },
    { name: 'other' },
    { formal_stmt: item.formal_stmt.replace('sorry', 'rfl') },
    { formal_stmt: item.formal_stmt.replace('x = x', 'by trivial') },
    { header: item.header + '\nimport Other' },
    { header: item.header + '\nopen X; example : True := by trivial' },
    { header: 'import Mathlib\nattribute [simp] test' },
  ]) {
    assert.equal(proofnetTask({ ...item, ...change }), undefined)
  }
})
