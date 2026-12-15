import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { contestWorker } from '../../server/mathlib.ts'
import { extract } from './panel.ts'
import { candidate, inspect } from './verify.ts'
import type { Repair } from './premises.ts'
import { probe } from './type-fit.ts'

export function fixture(
  proof = 'exact Nat.add_com a b',
  goal = 'a + b = b + a',
  names = ['Nat.add_assoc', 'Nat.add_comm'],
): Repair {
  const [row] = extract(
    'theorem proofnet_1 (a b : ℕ) : ' + goal + ' := by\n  sorry',
    'Valid',
    'ProofNetVerified',
  ).rows
  const task = { ...row, opens: [] }
  const source = sha(candidate(task, { kind: 'direct', proof }))
  return {
    task,
    proof,
    source,
    phase: 0,
    name: 'Nat.add_com',
    log: 'Unknown constant `Nat.add_com`',
    suggestions: names.map((name) => ({ name, signature: name })),
  }
}
export async function controls() {
  const good = [
    fixture(),
    fixture('have h : a + b = b + a := Nat.add_com b b\nexact h'),
    fixture('exact Nat.add_com b b'),
    fixture('intro hab\nexact Nat.add_com b b', 'a ≤ b → a < b + 1', ['Nat.lt_succ_of_le']),
  ]
  for (const [i, c] of good.entries()) {
    const { hits, proof } = await probe(c, 120000)
    assert(proof && hits?.length === 1 && hits[0].name === c.suggestions.at(-1)?.name)
    assert.equal(hits[0].edit?.term, i === 0 ? undefined : i === 1)
    const src = candidate(c.task, { kind: 'direct', proof })
    const v = inspect(src, 'candidate', await contestWorker(src, 120000))
    assert(v.ok)
  }
  const partial = await probe(
    fixture('constructor\n· exact Nat.add_com a b\n· fail', 'a + b = b + a ∧ False'),
    120000,
  )
  assert(!partial.proof && partial.hits?.length && partial.hits.every((h) => !h.complete))
  for (const c of [
    fixture('exact Nat.add_com a b', 'a + b = b + a', ['Nat.add_assoc']),
    fixture('exact Nat.add_com b b', 'a < b + 1', ['Nat.lt_succ_of_le']),
    fixture('first | exact Nat.add_com a b | rfl', 'a = a'),
    fixture('have add_comm : a = a := rfl\nexact Nat.add_com', 'a = a', ['add_comm']),
  ]) {
    const { hits, proof } = await probe(c, 120000)
    assert.deepEqual(hits, [])
    assert.equal(proof, null)
  }
  return { rechecked: good.length, partial: 1, abstained: 4, providerCalls: 0 }
}
if (import.meta.main) console.log(JSON.stringify(await controls()))
