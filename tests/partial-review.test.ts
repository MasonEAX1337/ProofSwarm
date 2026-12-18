import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sha } from '../verifier/official/pins.ts'
import { helper, type Target } from '../server/campaign/assembly.ts'
import { reviewGaps } from '../server/campaign/partial-review.ts'
import type { Checked, Query } from '../server/campaign/ladder-lean.ts'

const t: Target = {
  id: 'Demo.goal',
  decl: 'Demo.goal',
  module: 'Demo',
  context: '',
  difficulty: 0,
  family: 'demo',
  goal: 'original',
}
const s = { target: 'demo', proof: 'skip', facts: ['∀ (n : ℕ), n ≠ 0 → n + 1 > n'] }
const proof = `classical
have first : ∀ x : ℕ, x ≤ x + 1 := by
  intro x
have count : ∀ p : Prop, (if p then 1 else 0 : ℕ) ≤ 1 := by
  intro p
  split <;> omega
intro n hn
let k : ℕ := n + 1
have mid : k > 0 := by
  dsimp [k]
by_cases he : ∃ x : ℕ, x = n
swap
· exact (he ⟨n, rfl⟩).elim
rcases he with ⟨x, hx⟩
let b : ℕ := k + x
have ht := bundle first count mid (fun x y => ⟨R.symm, R.symm⟩)
by_cases h : b = 0
· omega
suffices last : b ≥
    1 by
  exact ht last
dsimp [b]`
const feedback = [
  'Line 6, column 30: unsolved goals',
  'Line 13, column 18: unsolved goals',
  'Line 20, column 47: Application type mismatch: The argument\n  R.symm\nhas type\n  Std.Symm R.rel\nbut is expected to have type\n  R.rel x y → R.rel y x\nin the application\n  Iff.intro R.symm',
  'Line 4, column 30: unsolved goals\ncase neg\nh : ¬b = 0\n⊢ k + x ≥ 1',
].join('\n')
const rejection: Checked = {
  ok: false,
  source: sha(helper(t, s, 0, proof)),
  worker: 'original',
  log: '',
  errors: 4,
  feedback,
}

// Synthetic receipts exercise routing and refusal only. Lean adjudicates real proposals.
function fixture(fail = '') {
  const checks: Query[] = []
  const check = (q: Query): Checked => {
    checks.push(q)
    const code = q.code
    const base = { source: sha(code), worker: String(checks.length), log: '' }
    if (fail === 'worker') base.worker = 'original'
    if (q.kind === 'term') return { ...base, ok: true, used: fail !== 'unused' }
    if (code.includes(':= by\n  skip\n'))
      return { ...base, ok: false, errors: fail === 'blank' ? 2 : 1, log: 'unsolved goals' }
    if (!code.includes('theorem psConditional')) {
      if (code.includes('theorem psFact1 ') || !code.includes('open scoped Classical'))
        return { ...base, ok: false, errors: 1, log: 'unsolved goals' }
    } else {
      for (const id of ['psGap1', 'psGap2', 'psGap3', 'psFact2']) {
        if (!code.includes(id + ' : '))
          return { ...base, ok: fail === 'deletion', log: 'Unknown identifier `' + id + '`' }
      }
      if (fail === 'continuation') return { ...base, ok: false, log: 'unsolved goals' }
    }
    return { ...base, ok: true }
  }
  return { checks, check }
}
test('recover classical context, close a local failure and the last negative branch, then verify every use', async () => {
  const { check, checks } = fixture()
  const r = await reviewGaps(t, s, proof, rejection, check)
  assert(r.qualified)
  assert.deepEqual(
    r.obligations.map((g) => g.local),
    ['first', 'mid', 'last'],
  )
  assert.match(r.obligations[1].statement, /let k : ℕ := n \+ 1; k > 0/)
  assert.match(
    r.obligations[2].statement,
    /∀ \(x : ℕ\), x = n → let b : ℕ := k \+ x; ¬ \(b = 0\) → b ≥ 1/,
  )
  assert.deepEqual(
    r.proved.map((g) => g.local),
    ['count'],
  )
  const codes = checks.map((q) => q.code)
  const body = codes.find((c) => c.includes('theorem psConditional'))!
  assert(body.includes('set_option autoImplicit false in'))
  assert(body.includes('exact psGap3 n hn x hx h'))
  assert(body.includes('⟨R.symm.symm x y, R.symm.symm y x⟩'))
  assert.equal(codes.filter((c) => c === body).length, 2)
  assert.equal(codes.filter((c) => c === codes[1]).length, 2)
  assert(
    checks.some(
      (q) =>
        q.kind === 'term' &&
        q.code.includes('hasLooseBVar 2') &&
        q.code.includes('getUsedConstants.contains `psFact2'),
    ),
  )
})
test('do not qualify an unverified dependency, incorrect blank control or incomplete diagnostic set', async () => {
  for (const fail of ['unused', 'blank', 'deletion', 'continuation']) {
    assert.equal(
      (await reviewGaps(t, s, proof, rejection, fixture(fail).check)).qualified,
      false,
      fail,
    )
  }
  for (const v of [
    { errors: 5 },
    { errors: null },
    { feedback: feedback.replace('case neg', 'case pos') },
    { feedback: feedback.replace('Std.Symm', 'Other') },
  ]) {
    assert.equal(
      (await reviewGaps(t, s, proof, { ...rejection, ...v }, fixture().check)).qualified,
      false,
    )
  }
  await assert.rejects(reviewGaps(t, s, proof, rejection, fixture('worker').check))
  await assert.rejects(reviewGaps(t, s, proof + '\ntrivial', rejection, fixture().check))
})
test('the review cannot supply missing scope or invent premises from failure text', async () => {
  const altered = proof.slice('classical\n'.length)
  const shifted = feedback.replace(
    /Line (\d+),/g,
    (_, n) => 'Line ' + (Number(n) > 4 ? Number(n) - 1 : n) + ',',
  )
  const { check, checks } = fixture()
  const r = await reviewGaps(
    t,
    s,
    altered,
    { ...rejection, feedback: shifted, source: sha(helper(t, s, 0, altered)) },
    check,
  )
  assert(!r.qualified)
  assert(checks.length === 2 && checks.every((q) => !q.code.includes('open scoped Classical')))
  for (const message of [
    feedback + 'x'.repeat(1400),
    feedback.replace('Line 13', 'Line 200'),
    feedback.replace('case neg', 'case pos'),
    feedback.replace('Line 13', 'Line 12'),
  ]) {
    const f = fixture()
    const q = await reviewGaps(t, s, proof, { ...rejection, feedback: message }, f.check)
    assert(!q.qualified)
    assert(!f.checks.length)
  }
  const a = fixture()
  await reviewGaps(
    t,
    s,
    proof,
    { ...rejection, feedback: feedback.replace('⊢ k + x ≥ 1', '⊢ inventedPremise') },
    a.check,
  )
  assert(a.checks.length && a.checks.every((q) => !q.code.includes('inventedPremise')))
})

test('apply the symmetry field to both explicit endpoints in the source order', async () => {
  const renamed = proof.replace('fun x y => ⟨R.symm', 'fun left right => ⟨R.symm')
  const { check, checks } = fixture()
  await reviewGaps(t, s, renamed, { ...rejection, source: sha(helper(t, s, 0, renamed)) }, check)
  assert(checks.some((q) => q.code.includes('⟨R.symm.symm left right, R.symm.symm right left⟩')))
})
