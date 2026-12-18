import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generalize, recoverStructure } from '../server/campaign/descent.ts'
import { propose, observe } from '../server/campaign/pivot.ts'
import { direct, type Target } from '../server/campaign/assembly.ts'
import { sha } from '../verifier/official/pins.ts'

const target: Target = {
  id: 'Test.demo',
  decl: 'Test.demo',
  module: 'Test',
  difficulty: 39,
  context: '',
  family: 'test',
  goal: '∀ size : ℕ, 3 ≤ size → ∀ t : Fin size, ok size t',
}
test('derive a minimal counterexample argument and an extension from an arbitrary predicate', () => {
  assert(!propose(target))
  const down = generalize(target, 'descent', false)!
  assert.equal(down.facts.length, 2)
  assert(down.facts[0].includes('3 ≤ size') && down.facts[1].includes('psM < psK'))
  assert(down.proof.includes('psFact1') && down.proof.includes('psFact2'))
  const up = generalize(target, 'extension', true)!
  assert.equal(up.facts.length, 1)
  assert(up.facts[0].includes('psP (psK + 1)') && !up.facts[0].includes('psM < psK'))
  assert(!up.proof.includes('psFact2'))
  for (const goal of ['∀ x : ℤ, P x', '∃ x : ℕ, P x', '∀ k : ℕ, psP k', '∀ k : ℕ, sorry'])
    assert.equal(generalize({ ...target, goal }, 'extension', false), null)
})
function reject(proof: string) {
  return observe(target, proof, {
    ok: false,
    source: sha(direct(target, proof)),
    worker: 'x',
    log: 'does not compile\nOMASubmission_1.lean:5:0: error: unsolved goals',
  })
}
test('wait for a stall, avoid another induction, keep unsolved base cases, and require confirmation', async () => {
  const decline = async () => {
    throw Error('no verification should have been run')
  }
  const first = reject('induction k')
  const stalled = [first, reject('induction size')]
  assert.equal(await recoverStructure(target, [first], decline), null)
  let n = 0
  const r = await recoverStructure(target, stalled, async (q) => {
    const missing = ['psFact1', 'psFact2'].find(
      (s) =>
        q.code.includes(s) && !q.code.includes('(' + s + ' :') && !q.code.includes('theorem ' + s),
    )
    const ok = !missing && !q.code.includes('  skip\n') && !q.code.includes('psBoundary')
    return {
      ...(q.countErrors ? { errors: 1 } : {}),
      worker: String(++n),
      ok,
      source: sha(q.code),
      log: missing ? 'Unknown identifier `' + missing + '`' : 'unsolved goals',
      ...(q.kind === 'term' ? { used: true } : {}),
    }
  })
  assert.equal(r?.method, 'descent')
  assert.equal(r?.split.facts.length, 2)
  assert.equal(r?.base, false)
  await assert.rejects(
    recoverStructure(target, stalled, async (q) => ({
      worker: 'duplicate',
      source: sha(q.code),
      ok: true,
      log: 'ok',
    })),
  )
})
test('rank by existing development order, freeze the first difficult fallback and exclude holds', async () => {
  const { screen } = await import('../benchmarks/campaign/descent.ts')
  const sample = [
    { ...target, id: 'easy', difficulty: 2 },
    { ...target, id: 'specialized', goal: '∀ n : ℕ, property n (n / 2)' },
    { ...target, id: 'other', goal: '∀ n : ℤ, property n' },
    target,
    { ...target, id: 'second' },
  ]
  assert.deepEqual(screen(sample), { eligible: 5, specialized: 1, additional: 3, first: target })
})

test('a new search cannot borrow stall evidence from a different theorem', async () => {
  const stalled = [reject('intro k'), reject('induction k')]
  const other = { ...target, id: 'Test.fresh', decl: 'Test.fresh' }
  await assert.rejects(
    recoverStructure(other, stalled, async () => {
      throw Error('tried unrelated theorem')
    }),
    /target/i,
  )
})
test('a checked suggestion is bound to its own target and supports a fresh writer', async () => {
  const { redirect } = await import('../server/campaign/pivot.ts')
  const stalled = [reject('intro k'), reject('induction k')]
  const split = generalize(target, 'descent', true)!
  const prompt = redirect(target, stalled, 'no_reduction', split)
  assert(prompt.includes(split.facts[0]) && prompt.includes('UNSOLVED'))
  assert.throws(() => redirect(target, stalled, 'no_reduction', { ...split, target: sha('other') }))
})

test('failed conditional proof can change direction, failed controls block qualification', async () => {
  const stalled = [reject('intro k'), reject('induction k')]
  for (const good of [true, false]) {
    let n = 0,
      failFirst = true
    const r = await recoverStructure(target, stalled, async (q) => {
      const conditional = q.code.includes('theorem psConditional')
      const cut = conditional && !q.code.includes('(psFact1 :')
      const blank = q.code.includes('  skip\n')
      if (conditional && failFirst) {
        assert(q.code.includes('psM < psK'))
        failFirst = false
        return { worker: String(++n), source: sha(q.code), ok: false, log: 'unsolved goals' }
      }
      if (conditional) {
        assert(q.code.includes('psP (psK + 1)') || cut)
        assert(q.code.includes('open scoped Classical\n\nset_option autoImplicit false in'))
      }
      return {
        worker: String(++n),
        source: sha(q.code),
        ok: !cut && !blank,
        log: cut ? 'Unknown identifier `psFact1`' : blank ? 'unsolved goals' : 'ok',
        ...(q.countErrors ? { errors: 1 } : {}),
        ...(q.kind === 'term' ? { used: good } : {}),
      }
    })
    if (good) assert.equal(r?.method, 'extension')
    else assert.equal(r, null)
  }
})
