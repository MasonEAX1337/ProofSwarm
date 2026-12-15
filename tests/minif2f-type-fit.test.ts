import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixture } from '../benchmarks/minif2f/type-fit-controls.ts'
import { query, parse, proposal, reconstruct, prioritize } from '../benchmarks/minif2f/type-fit.ts'
import { check, trial, summarize } from '../benchmarks/minif2f/phase16.ts'
import { sha } from '../verifier/official/pins.ts'
import { candidate } from '../benchmarks/minif2f/verify.ts'

const task = fixture()
const q = query(task)
const item = { name: 'Nat.add_comm', complete: true, edit: null }
function result(hits: unknown, at = q.line) {
  return {
    code: 1,
    out: JSON.stringify({
      fileName: 'Helper.lean',
      severity: 'error',
      caption: '',
      pos: { line: at, column: 2 },
      data: 'PS_FIT ' + JSON.stringify(hits),
    }),
  }
}
test('bind diagnostic to a failed source and restrict all generated names', () => {
  assert.throws(() => query({ ...task, proof: task.proof + 'x' }))
  assert.throws(() => query({ ...task, source: 'different' }))
  assert.throws(() => query({ ...task, task: { ...task.task, split: 'Test' } }))
  assert.throws(() =>
    query({ ...task, suggestions: [{ name: 'Nat.add_comm"\n#eval 1', signature: '' }] }),
  )
  assert.throws(() => query({ ...task, suggestions: [...task.suggestions, ...task.suggestions] }))
  assert.throws(() => query({ ...task, suggestions: [{ name: task.name, signature: '' }] }))
  assert.throws(() => query({ ...task, log: 'other issue' }))
  assert(!q.code.includes('theorem candidate '))
})
test('reject forged hits, duplicated ranks, unbound messages and bad exits', () => {
  assert.deepEqual(parse(q, result([item])), [item])
  assert.throws(() => parse(q, result([item], q.line - 1)))
  assert.throws(() => parse(q, { code: 0, out: result([]).out }))
  assert.throws(() => parse(q, result([{ ...item, name: 'Other.theorem' }])))
  assert.throws(() => parse(q, result([{ ...item, proof: 'arbitrary' }])))
  assert.throws(() => parse(q, result([{ ...item, complete: false }, item])))
  assert.throws(() => parse(q, result([{ ...item, name: 'Nat.add_assoc' }, item])))
  assert.throws(() => parse(q, result([{ ...item, edit: { start: 1, stop: 2, term: true } }])))
  assert.equal(parse(q, { code: 1, out: result([]).out + '\n' + result([]).out }), null)
})
test('rebuild only the named reference, preserving qualified suffixes and identifiers', () => {
  const row = fixture(
    'have x := Nat.add_com a b\nhave y := Nat.add_comm b a\nexact Nat.add_com.symm',
  )
  const ref = query(row)
  assert.equal(
    reconstruct(ref, item),
    'have x := Nat.add_comm a b\nhave y := Nat.add_comm b a\nexact Nat.add_comm.symm',
  )
  assert.throws(() => reconstruct(ref, { ...item, name: 'Nat.mul_comm' }))
})
test('rebuild application at the UTF-8 range with a fixed tactic and no injected text', () => {
  const row = fixture('have h₁ : a + b = b + a := Nat.add_com b b\nexact h₁')
  const ref = query(row)
  const start = ref.offset + Buffer.byteLength(ref.body.split('Nat.add_com')[0])
  const edit = { start, stop: start + Buffer.byteLength('Nat.add_com b b'), term: true }
  assert.equal(
    reconstruct(ref, { ...item, edit }),
    'have h₁ : a + b = b + a := by solve | apply Nat.add_comm <;> assumption\nexact h₁',
  )
  assert.throws(() => reconstruct(ref, { ...item, edit: { ...edit, stop: start + 5 } }))
  assert.throws(() => reconstruct(ref, { ...item, edit: { ...edit, start: start - 1000 } }))
})
test('reorder without dropping the tail or offering an unfinished proof', () => {
  const partial = { ...item, complete: false }
  assert.equal(proposal(q, null), null)
  assert.equal(proposal(q, [partial]), null)
  assert.equal(proposal(q, [item]), 'exact Nat.add_comm a b')
  assert.deepEqual(
    prioritize(task, [partial]).map((x) => x.name),
    ['Nat.add_comm', 'Nat.add_assoc'],
  )
  assert.deepEqual(prioritize(task, null), task.suggestions)
  assert.deepEqual(
    task.suggestions.map((x) => x.name),
    ['Nat.add_assoc', 'Nat.add_comm'],
  )
})
const pos = {
  line: candidate(task.task, { kind: 'direct', proof: 'exact Nat.add_comm a b' })
    .trimEnd()
    .split('\n').length,
  column: 0,
}
const ok = {
  code: 0,
  out: JSON.stringify({
    pos,
    severity: 'information',
    fileName: 'Helper.lean',
    data: "'candidate' depends on axioms: [propext, Classical.choice, Quot.sound]",
  }),
}
const fail = {
  code: 1,
  out: JSON.stringify({ pos, severity: 'error', fileName: 'Helper.lean', data: 'unsolved goals' }),
}
test('require repeat agreement, ordinary audit and deletion failure for a repair', async () => {
  const calls: string[] = []
  const row = await trial(task, async (kind) => {
    calls.push(kind)
    return { ms: 10, raw: kind === 'probe' ? result([item]) : kind.startsWith('fit') ? ok : fail }
  })
  assert.deepEqual(calls, ['probe', 'first', 'fit', 'fit-repeat', 'deletion'])
  assert.equal(
    row.matched?.source,
    sha(candidate(task.task, { kind: 'direct', proof: 'exact Nat.add_comm a b' })),
  )
  const s = summarize([row])
  assert.equal(s.gained, 1)
  assert.equal(s.matched.ms, 30)
  assert.equal(s.baseline.ms, 10)
  assert(!s.enabled)
  await assert.rejects(
    check(
      task,
      'exact Nat.add_comm a b',
      async (kind) => ({ ms: 10, raw: kind === 'fit' ? ok : fail }),
      'fit',
    ),
  )
  await assert.rejects(
    trial(task, async (kind) => ({ ms: 10, raw: kind === 'probe' ? result([item]) : ok })),
  )
})
test('identical proposals share physical checks and charge both methods', async () => {
  const calls: string[] = []
  const row = await trial(task, async (kind) => {
    calls.push(kind)
    return { ms: 10, raw: kind === 'probe' ? result([{ ...item, name: 'Nat.add_assoc' }]) : fail }
  })
  assert.deepEqual(calls, ['probe', 'first'])
  const s = summarize([row])
  assert.equal(s.matched.ms, 20)
  assert.equal(s.shared, 1)
  assert.equal(s.matched.verified, 0)
})
