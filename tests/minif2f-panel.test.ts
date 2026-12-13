import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { extract, conflict, sources, counts, strata } from '../benchmarks/minif2f/panel.ts'
import { headers, candidate, inspect } from '../benchmarks/minif2f/verify.ts'
import { packet } from '../benchmarks/minif2f/cli.ts'
import lock from '../benchmarks/minif2f/panel.lock.json' with { type: 'json' }

const fixture =
  '/-- Private worked answer. -/\ntheorem induction_secret (n : ℕ) (h : 1 ≤ n) :\n  n ≤ answer(n) := by\n  sorry\n'
const t = extract(fixture, 'Valid').rows[0]
test('miniF2F uses solution-free declarations and refuses placeholders, proofs and variants', () => {
  assert.equal(t.proposition, '∀ (n : ℕ) (h : 1 ≤ n), n ≤ (n)')
  assert.equal(t.induction, '∀ (h : 1 ≤ n), n ≤ (n)')
  assert.equal(t.line, 2)
  assert.doesNotMatch(JSON.stringify(packet(t)), /secret|Private|sorry|answer|proof|Valid/)
  for (const change of [
    fixture.replace('answer(n)', 'answer(sorry)'),
    fixture.replace('  sorry', '  omega'),
    fixture.replace('secret', 'secret.variants.alt'),
    fixture.replace('  n ≤', '  by exact True.intro --'),
    fixture.replace('ℕ', 'ℚ'),
  ]) {
    assert.equal(extract(change, 'Valid').rows.length, 0)
  }
  assert.throws(() => extract(fixture + fixture, 'Valid'), /Duplicate/)
  assert.throws(() => packet({ ...t, split: 'Test' }), /sealed/)
})

test('miniF2F blocks close templates, problem variants and duplicate statements', () => {
  const item = (id: string, statement: string) =>
    extract('theorem ' + id + ' ' + statement + ' := by\n  sorry', 'Test').rows[0]
  const a = item('imo_1964_p1_1', '(n : ℕ) : n + 1 > 0')
  const b = item('imo_1964_p1_2', ': True')
  assert.ok(conflict(a, b))
  assert.ok(conflict(a, item('mathd_algebra_9', '(x : ℕ) : x + 2 > 0')))
  assert.ok(conflict(a, item('mathd_algebra_10', a.statement)))
  assert.ok(!conflict(a, item('mathd_numbertheory_2', '(a b : ℤ) (h : a = b) : a ∣ b')))
  assert.equal(lock.size, (counts.Valid + counts.Test) * strata.length)
  assert.equal(lock.staged, 10)
  assert.notEqual(lock.holdout, lock.development)
})
test('miniF2F pin failures stop offline and cannot replace an existing source', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ps-mini-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  assert.throws(() => sources(dir), /Missing/)
  mkdirSync(join(dir, 'MiniF2F'))
  writeFileSync(join(dir, 'MiniF2F/Valid.lean'), 'altered')
  assert.throws(() => sources(dir, true), /Changed/)
})
test('benchmark candidates cannot change headers and only complete solutions get the exact statement check', () => {
  const code = candidate(t, { kind: 'direct', proof: 'exact le_rfl' })
  assert.match(code, /example : PSGoal := @candidate/)
  assert.ok(code.endsWith('#print axioms candidate\n'))
  assert.doesNotMatch(code, /secret|sorry|import MiniF2F/)
  for (const proof of ['sorry', 'admit', 'native_decide', 'trivial\naxiom bad : False', '#eval 1'])
    assert.throws(() => candidate(t, { kind: 'direct', proof }))
  assert.match(headers([t]), /baseCase.*stepCase/)
  assert.doesNotMatch(headers([t]), /sorry|induction_secret|theorem candidate/)
  assert.doesNotMatch(candidate(t, { kind: 'base', proof: 'simp' }), /example : PSGoal/)
  assert.throws(() => candidate({ ...t, induction: null }, { kind: 'step', proof: 'skip' }))
  const report = (data: string, line = code.trimEnd().split('\n').length) => ({
    code: 0,
    out: JSON.stringify({
      fileName: 'Helper.lean',
      pos: { line, column: 0 },
      severity: 'information',
      data,
    }),
  })
  assert.ok(inspect(code, 'candidate', report("'candidate' depends on axioms: [propext]")).ok)
  assert.equal(
    inspect(code, 'candidate', report("'candidate' depends on axioms: [sorryAx]")).ok,
    false,
  )
  assert.throws(() =>
    inspect(code, 'candidate', report("'candidate' does not depend on any axioms", 1)),
  )
  assert.throws(() => inspect(code, 'candidate', { code: 137, out: '' }))
  assert.throws(() => inspect(code, 'candidate', { code: 1, out: 'out of memory' }))
})
