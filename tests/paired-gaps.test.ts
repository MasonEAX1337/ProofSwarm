import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sha } from '../verifier/official/pins.ts'
import { direct, splitPlan, type Target } from '../server/campaign/assembly.ts'
import { pairedGaps, qualifyPair } from '../server/campaign/paired-gaps.ts'
const target: Target = {
  id: 'Fixture.test',
  decl: 'Fixture.test',
  goal: '∀ n : ℕ, n.factorial ∣ n ^ n',
  module: 'FormalConjectures.Fixture',
  difficulty: 32,
  family: 'synthetic',
  context: '',
}
const first = '∀ m : ℕ, m.Prime → 1 < m'
const second = '∀ i : ℕ, Even (2 * i)'
const body = [
  'classical',
  'have small : ' + first + ' := by',
  '  exact broken_one',
  'have saved : 1 = 1 := rfl',
  'have parity : ' + second + ' := by',
  '  exact broken_two',
  'intro n',
  'have hp := parity n',
  'exact combine saved small hp',
]
const statement = direct(target, body.join('\n'))
const expected = splitPlan(
  target,
  'classical\nhave saved : 1 = 1 := rfl\nintro n\nhave hp := psFact2 n\nexact combine saved psFact1 hp',
  [first, second],
)!
const diagnostic = (code: string, lines: number[]) => ({
  ok: false,
  source: sha(code),
  worker: 'id',
  log:
    'does not compile\n' +
    lines.map((n) => 'OMASubmission_1.lean:' + n + ':4: error: failed').join('\n'),
})
test('two disjoint named proof bodies account for all diagnostics and retain unrelated tactics', () => {
  const d = diagnostic(statement, [10, 7, 10])
  assert.deepEqual(pairedGaps(target, statement, d), expected)
  const probe = {
    worker: 'other',
    digest: 'p',
    sites: [
      [7, 4],
      [10, 4],
    ] as [number, number][],
  }
  const v = { ...d, log: 'clipped', probe }
  assert.deepEqual(pairedGaps(target, statement, v), expected)
  assert.deepEqual(v.probe.sites, [
    [7, 4],
    [10, 4],
  ])
  for (const lines of [[7], [7, 9], [7, 10, 12], [7, 10, 8], [10, 13]])
    assert.equal(pairedGaps(target, statement, diagnostic(statement, lines)), null)
  for (const patch of [
    { source: 'mismatch' },
    { ok: true },
    { log: d.log + ' maximum recursion depth' },
  ])
    assert.equal(pairedGaps(target, statement, { ...d, ...patch }), null)
  for (const edited of [
    statement.replace('exact broken_two', 'exact small'),
    statement.replace('parity n', 'other n'),
    statement.replace('have parity', 'let parity'),
    statement.replace('small :', 'parity :'),
  ])
    assert.equal(pairedGaps(target, edited, diagnostic(edited, [7, 10])), null)
})
test('both binders must be used and each blank and deletion control must fail as intended', async () => {
  for (const fail of [-1, 0, 1, 2, 3, 4, 5]) {
    let i = 0
    const ok = await qualifyPair(target, expected, async (q, fresh) => {
      const n = i++,
        v = { source: sha(q.code), worker: String(n) }
      assert(fresh)
      if (n === 0) return { ...v, ok: n !== fail, log: 'conditional' }
      if (n === 5) {
        assert.equal(q.kind, 'term')
        assert.match(q.code, /hasLooseBVar 1/)
        assert.match(q.code, /hasLooseBVar 0/)
        return { ...v, ok: true, used: n !== fail, log: 'compiled' }
      }
      const id = n <= 2 ? 'psFact1' : 'psFact2'
      if (n % 2 === 0) {
        assert(!q.code.includes('(' + id + ' :'))
        assert(q.code.includes(id === 'psFact1' ? '(psFact2 :' : '(psFact1 :'))
      }
      return {
        ...v,
        ok: false,
        log:
          n === fail
            ? 'unrelated error'
            : n % 2
              ? 'unsolved goals'
              : 'Unknown identifier `' + id + '`',
      }
    })
    assert.equal(ok, fail < 0)
  }
})
