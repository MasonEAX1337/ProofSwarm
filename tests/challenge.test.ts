import assert from 'node:assert/strict'
import { test } from 'node:test'
import { notedStatement, standalone } from '../benchmarks/minif2f/escalation-panel.ts'
import {
  choose,
  dependencyControls,
  lostDependency,
  successfulParent,
} from '../server/campaign/challenge.ts'
import { sha } from '../verifier/official/pins.ts'
const id = 'putnam_1900_b6'
const text = `import Mathlib

-- Note: fixture with a sequence
/-- No model input from this description. -/
theorem ${id}
(S : Fin 2 → ℕ)
: ∃ (u : ℕ → (Fin 2 → ℕ)) (N : ℕ), u 0 = S ∧ (∀ n : Fin N, u n = u n) :=
sorry
`
test('challenge imports a standalone declaration with a leading note without changing prior pools', () => {
  assert.equal(standalone(id, text), undefined)
  const t = notedStatement(id, text)!
  assert.equal(t.id, id)
  assert.equal(t.line, 5)
  assert.equal(t.statementHash, sha(t.proposition))
  assert(!t.statement.includes('fixture'))
  assert(!t.statement.includes('description'))
  assert.equal(t.statement, standalone(id, text.replace(/^-- Note: .*$/m, ''))!.statement)
  for (const bad of [
    text.replace('import Mathlib', 'import Mathlib\nimport Other'),
    text.replace('-- Note:', 'axiom privateSolution : False\n-- Note:'),
    text.replace(':=\nsorry', ':= by trivial'),
    text.replace(' :=\nsorry', ' :=\nanswer(sorry)'),
    text.replace('(S :', '-- Note: ignored\n(S :'),
    text.replace('-- Note:', '-- Not a source note:'),
  ])
    assert.equal(notedStatement(id, bad), undefined)
  assert.equal(notedStatement('putnam_1901_b6', text), undefined)
})
test('lock a single advanced finite path task, reject family overlap or ambiguity rather than substituting', () => {
  const t = notedStatement(id, text)!
  assert.deepEqual(choose([t], []), t)
  for (const other of [
    { ...t, id: 'putnam_1900_b5' },
    { ...t, split: 'Test' as const },
    { ...t, statement: ': True' },
  ])
    assert.throws(() => choose([other], []))
  assert.throws(() => choose([t, t], []))
  assert.throws(() => choose([t], [{ ...t, family: 'other', statementHash: 'other' }]))
  assert.throws(() => choose([t], [{ ...t, shape: 'other', statementHash: 'other' }]))
})
test('a partial, failed, over-budget or unconfirmed prior study cannot unlock another live search', () => {
  const rows = Array.from({ length: 9 }, (_, i) => ({
    id: 'p' + i,
    status: 'verified',
    pastSmall: false,
    digest: sha('d' + i),
  }))
  const proofs = rows.map((r) => ({
    id: r.id,
    ledger: r.digest,
    verification: { ok: true, source: sha(r.id) },
    deletion: { ok: false, log: 'unsolved goals' },
    original: { source: sha('orig' + r.id) },
  }))
  successfulParent('complete', rows, proofs)
  assert.throws(() => successfulParent('open', rows, proofs))
  assert.throws(() => successfulParent('complete', rows.slice(1), proofs))
  assert.throws(() => successfulParent('complete', rows, [...proofs.slice(1), proofs[1]]))
  for (const row of [
    { ...rows[0], pastSmall: true },
    { ...rows[0], status: 'stalled' },
    { ...rows[0], digest: 'wrong' },
  ])
    assert.throws(() => successfulParent('complete', [row, ...rows.slice(1)], proofs))
  for (const bad of [
    { ...proofs[0], deletion: { ok: true, log: '' } },
    { ...proofs[0], verification: { ok: false, source: sha('x') } },
    { ...proofs[0], deletion: { ok: false, log: 'timeout' } },
  ])
    assert.throws(() => successfulParent('complete', rows, [bad, ...proofs.slice(1)]))
})
test('ablate only unambiguous named local facts and require a matching Lean rejection', () => {
  const proof = [
    'have h1 : True := by',
    '  trivial',
    'have h10 : True := h1',
    'have unused : True := h10',
    'exact h10',
  ].join('\n')
  const ablated = dependencyControls(proof)
  assert.deepEqual(ablated.map((x) => x.name).sort(), ['h1', 'h10'])
  assert.equal(
    ablated.find((x) => x.name === 'h1')!.proof,
    'have h10 : True := h1\nhave unused : True := h10\nexact h10',
  )
  assert.equal(dependencyControls('have h1 : True := by trivial\nexact h10').length, 0)
  assert.equal(
    dependencyControls('have h : True := by trivial\nhave h : True := by trivial\nexact h').length,
    0,
  )
  assert(lostDependency('h1', false, 'Unknown identifier `h1`'))
  assert(lostDependency('h1', false, 'Unknown identifier `h1.continuous.mul`'))
  for (const m of ['Unknown identifier `h10`', 'unsolved goals', 'invalid syntax', 'time out'])
    assert(!lostDependency('h1', false, m))
  assert(!lostDependency('h1', true, 'Unknown identifier `h1`'))
})
