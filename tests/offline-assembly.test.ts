import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sha, versions } from '../verifier/official/pins.ts'
import { assemble, helper, splitPlan, type Target } from '../server/campaign/assembly.ts'
import type { Checked, Query } from '../server/campaign/ladder-lean.ts'
import { checkLocalAssembly } from '../benchmarks/campaign/offline-assembly.ts'

const t: Target = {
  id: 'demo',
  module: 'Demo',
  decl: 'Demo.original',
  family: 'fixture',
  goal: '1 ≤ 3 ∧ 2 ≤ 3',
  context: '',
  difficulty: 0,
}
const split = splitPlan(t, 'exact ⟨psFact1,psFact2⟩', ['1 ≤ 3', '2 ≤ 3'])!
const proof = 'omega'
const saved = { proof: 'decide', source: sha(helper(t, split, 1, 'decide')) }
const built = assemble(t, split, [proof, saved.proof])

function fake(failure = '') {
  const seen: Query[] = []
  function check(q: Query): Checked {
    seen.push(q)
    const source = sha(q.code),
      worker = failure === 'duplicate' ? 'old' : String(seen.length)
    const base = { source, worker, ok: true, log: 'accepted' }
    if (q.kind === 'term') return { ...base, used: failure !== 'unused' }
    if (q.code.includes('\n  skip\n'))
      return { ...base, ok: failure === 'blank', log: 'unsolved goals' }
    const i = built.without.indexOf(q.code)
    if (i !== -1)
      return {
        ...base,
        ok: false,
        log:
          failure === 'deletion'
            ? 'unrelated failure'
            : 'Unknown identifier `psFact' + (i + 1) + '`',
      }
    if (q.kind === 'helper') return { ...base, ok: failure !== 'upper' }
    return {
      ...base,
      ok: failure !== 'original',
      receipt: {
        ...versions,
        sha256: failure === 'digest' ? 'wrong' : source,
        verdict: { verdict: 'accepted' },
      },
    }
  }
  return { check, seen }
}
test('an offline fork verifies the exact archived construction, new helper, original and controls', () => {
  const { check, seen } = fake()
  const r = checkLocalAssembly(t, split, proof, saved, check)
  assert(r.verified && r.original === sha(built.code))
  assert.equal(seen.filter((q) => q.code === built.code).length, 3)
  assert.equal(seen.filter((q) => q.code === helper(t, split, 0, proof)).length, 3)
  assert(seen.some((q) => q.code === helper(t, split, 1, saved.proof)))
  assert(seen.some((q) => q.kind === 'term'))
  for (const code of built.without) assert(seen.some((q) => q.code === code))
})
test('a local candidate never bypasses verification, credit controls or prior source binding', () => {
  for (const fault of ['upper', 'original', 'unused', 'deletion', 'blank']) {
    const { check, seen } = fake(fault)
    assert(!checkLocalAssembly(t, split, proof, saved, check).verified)
    if (fault === 'upper') assert(seen.every((q) => q.kind === 'helper'))
  }
  for (const fault of ['duplicate', 'digest'])
    assert.throws(() => checkLocalAssembly(t, split, proof, saved, fake(fault).check))
  for (const bad of ['sorry', 'exact psFact2', 'omega\n#print axioms Demo.original'])
    assert.throws(() => checkLocalAssembly(t, split, bad, saved, fake().check))
  assert.throws(() =>
    checkLocalAssembly(t, split, proof, { ...saved, proof: 'omega' }, fake().check),
  )
})
