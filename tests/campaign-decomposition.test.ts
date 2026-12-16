import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sha } from '../verifier/official/pins.ts'
import { render } from '../server/campaign/capability.ts'
import { fromRejection, proposed, qualify, type Located } from '../server/campaign/decomposition.ts'
import type { Task } from '../benchmarks/minif2f/panel.ts'

const prop = '∀ (n : ℕ), n + 1 ≠ 0'
const t: Task = {
  id: 'putnam_1900_b5',
  family: 'fixture',
  tier: 'advanced',
  stratum: 'putnam',
  split: 'Valid',
  opens: [],
  line: 1,
  sourceHash: 's',
  shape: 'x',
  induction: null,
  statement: '(n : ℕ) : n + 1 ≠ 0',
  proposition: prop,
  statementHash: sha(prop),
}
const draft = [
  'let m : ℕ := n + 1',
  'have h : m = n + 1 := by rfl',
  ...Array(180).fill('skip'),
  'have h₁ : 0 < m := by',
  '  exact missing',
  'exact Nat.ne_of_gt h₁',
].join('\n')
function rejection(proof = draft): Located {
  const line = proof.split('\n').findIndex((l) => l.includes('missing'))
  return {
    ok: false,
    source: sha(render(t, proof)),
    worker: 'x',
    errors: 1,
    log: 'unknown',
    diagnostic: 'error',
    sites: [{ line, last: line, column: 8 }],
  }
}
test('Long drafts close over local definitions, typed hypotheses and the unchanged formal parameters', () => {
  const gap = fromRejection(t, draft, rejection())!
  assert.equal(gap.name, 'h₁')
  assert.equal(gap.fact, '∀ (n : ℕ), (let m : ℕ := n + 1; 0 < m)')
  assert.match(gap.conditional, /psCondition/)
  assert(!gap.conditional.includes('exact missing'))
  assert(!gap.deleted.includes('have h₁'))
  const dep = draft.replace('0 < m :=', 'h = h ∧ 0 < m :=')
  assert.match(fromRejection(t, dep, rejection(dep))!.fact, /∀ \(h : m = n \+ 1\),/)
  const multi = draft.replace('h₁ : 0 < m', 'h₁ :\n    0 < m')
  assert(fromRejection(t, multi, rejection(multi)))
})
test('Abstain on stale, ambiguous, unused, nonlocal, unmeasured and invalid diagnostics', () => {
  const v = rejection()
  for (const other of [
    { ok: true },
    { source: 'bad' },
    { errors: 2 },
    { sites: [] },
    { sites: [{ line: 183, last: 184, column: 3 }] },
    { sites: [{ line: 182, last: 182, column: 1 }] },
    { sites: [{ line: 183, last: 183, column: 999 }] },
  ])
    assert.equal(fromRejection(t, draft, { ...v, ...other }), null)
  for (const p of [
    draft.replace('gt h₁', 'gt h₁x'),
    draft.replace('have h₁', '  have h₁'),
    draft + '\nhave h₁ : True := by trivial',
    draft.replace('0 < m :=', 'False :='),
  ])
    assert.equal(fromRejection(t, p, rejection(p)), null)
  assert.throws(() => rejection('skip\n'.repeat(501) + draft))
})
test('A planned split needs checked implication, expected deletion, and no statement substitution', async () => {
  const proof = 'exact Nat.ne_of_gt psBridge'
  const gap = proposed(t, proof, '0 < n + 1')!
  assert.equal(gap.fact, '∀ (n : ℕ), 0 < n + 1')
  assert.equal(gap.deleted, render(t, proof))
  for (const g of [
    'False',
    'True',
    'n + 1 ≠ 0',
    prop,
    '0 < n\ntheorem invented : True',
    'by sorry',
    '(False)',
  ])
    assert.equal(proposed(t, proof, g), null)
  assert.equal(proposed(t, 'exact Nat.succ_ne_zero n', '0 < n + 1'), null)
  for (const mode of ['ok', 'unused', 'wrong', 'invalid', 'nonprop']) {
    let n = 0
    const r = await qualify(gap, async (code) => {
      const keep = code === gap.conditional
      const ok = keep ? mode !== 'invalid' : mode === 'unused'
      return {
        ok,
        source: sha(code),
        worker: 'w' + n++,
        log: code.includes('  skip\n') && mode !== 'nonprop' ? 'unsolved goals' : 'test',
        errors: ok ? 0 : 1,
        diagnostic: 'Unknown identifier `' + (mode === 'wrong' ? 'other' : 'psBridge') + '`',
      }
    })
    assert.equal(r.qualified, mode === 'ok')
  }
})
