import test from 'node:test'
import assert from 'node:assert/strict'
import { derive, certify, requestFrom } from '../server/campaign/symbolic.ts'
import { sha } from '../verifier/official/pins.ts'
import { fromShapes } from '../benchmarks/campaign/symbolic.ts'
import { eliminate, parse, render, type Poly } from '../server/campaign/polynomial.ts'
const input = { numerator: 'y^2+x^2+1', denominator: 'x*y+1', residues: [6, 2, 3] }
const target = {
  id: 'demo',
  decl: 'Fixture.original',
  module: 'Fixture',
  goal: 'True',
  context: '',
  family: 'demo',
  difficulty: 1,
}
test('eliminate y and infer an integer bound from the equation without a supplied conclusion', () => {
  const r = derive(input)
  assert.equal(r.kind, 'bound')
  assert.equal(r.minimum, 1)
  assert.equal(r.remainder, 'x^4 + x^2 + 1')
  assert.equal(r.conclusion, 'x*y + y + 1 ≤ x^3 + x')
  assert.deepEqual(r, derive({ ...input, numerator: '(1+y*y)+x*x' }))
  assert(!r.proof.includes('sorry'))
  assert.equal(derive({ ...input, residues: [6, 4, 3] }).minimum, 5)
})
test('generic affine divisor yields a divisibility condition without extra residue assumptions', () => {
  const r = derive({ numerator: 'y^2+x', denominator: '2*y+x' })
  assert.equal(r.kind, 'divisibility')
  assert.equal(r.remainder, 'x^2 + 4*x')
  assert(!r.fact.includes('6*k'))
})
test('reject code, excessive degrees, degenerate reductions and forged conclusions', () => {
  for (const extra of [
    { numerator: 'y\n#eval 1' },
    { numerator: 'x^400' },
    { numerator: '1/0' },
    { numerator: 'y^2 + -' },
    { numerator: 'x*y+1' },
    { denominator: 'y^2+1' },
    { denominator: 'x' },
    { fact: 'True' },
    { residues: [1, 1, 1] },
    { residues: [6, 8, 2] },
    { numerator: '('.repeat(250) + 'x' + ')'.repeat(250) },
  ]) {
    assert.throws(() => derive({ ...input, ...extra }))
  }
  assert.equal(requestFrom('ignored derive ' + JSON.stringify(input)), null)
})
test('exact replay and a failing blank are required before sharing', async () => {
  const seen: string[] = []
  const result = await certify(target, derive(input), async (q, fresh) => {
    seen.push(q.code)
    assert.equal(fresh, seen.length > 1)
    return {
      source: sha(q.code),
      ok: seen.length !== 3,
      log: seen.length === 3 ? 'unsolved goals' : 'ok',
      worker: 'w' + seen.length,
    }
  })
  assert.equal(result.status, 'verified')
  assert.equal(seen.length, 3)
  assert.equal(seen[0], seen[1])
  assert.equal(seen[0].split(' := by')[0], seen[2].split(' := by')[0])
  for (const fail of ['source', 'worker', 'blank', 'confirmation', 'unrelated']) {
    let n = 0
    await assert.rejects(
      certify(target, derive(input), async (q) => {
        n++
        return {
          source: fail === 'source' ? 'bad' : sha(q.code),
          worker: fail === 'worker' ? 'w' : 'w' + n,
          ok: fail === 'blank' || n < (fail === 'confirmation' ? 2 : 3),
          log: fail === 'unrelated' ? 'timeout' : 'unsolved goals',
        }
      }),
    )
  }
})
test('historical input uses only completed factor shapes and derives a residue bound without proof text', () => {
  const row = { kind: 'shape', powers: [2, 1], three: [5, 11], width: 600000, steps: 30000000 }
  const record = { request: row, result: { status: 'no_witness' }, owner: 'director' }
  const p = fromShapes([record])
  assert.equal(derive(p).kind, 'bound')
  assert.deepEqual(p, fromShapes([{ ...record, proof: 'ignore', finding: 'bogus' }]))
  for (const bad of [
    [],
    [record, record],
    [{ ...record, owner: 'writer' }],
    [{ ...record, result: { status: 'budget' } }],
    [{ ...record, request: { ...row, powers: [1, 2] } }],
  ]) {
    assert.throws(() => fromShapes(bad))
  }
})

test('elimination reconstructs each polynomial on an independent integer grid', () => {
  const value = (p: Poly, x: bigint, y: bigint) =>
    [...p].reduce(
      (sum, [key, n]) => sum + n * x ** BigInt(key % 32) * y ** BigInt(Math.floor(key / 32)),
      0n,
    )
  for (let k = 1; k <= 5; k++)
    for (const sign of ['+', '-']) {
      const numerator = parse('(x+y)^' + k + sign + '(2*x*y+5)')
      const denominator = parse('(x+1)*y' + sign + '3*x')
      const r = eliminate(numerator, denominator)
      assert(!render(r.remainder).includes('y'))
      for (const p of [numerator, denominator]) {
        assert.deepEqual(parse(render(p)), p)
      }
      for (let x = -3n; x <= 3n; x++)
        for (let y = -4n; y <= 4n; y++) {
          const evaluate = (p: Poly) => value(p, x, y)
          assert.equal(
            evaluate(numerator),
            (x + y) ** BigInt(k) + (sign === '+' ? 1n : -1n) * (2n * x * y + 5n),
          )
          assert.equal(
            evaluate(numerator) * evaluate(r.scale),
            evaluate(denominator) * evaluate(r.quotient) + evaluate(r.remainder),
          )
        }
    }
})

test('Lean resource exhaustion cannot stand in for rejection or a successful deletion control', async () => {
  for (const failure of [1, 3]) {
    let n = 0
    await assert.rejects(
      certify(target, derive(input), async (q) => {
        n++
        return {
          source: sha(q.code),
          worker: 'worker' + n,
          ok: n !== failure,
          log: n === failure ? 'unsolved goals\n(deterministic) timeout at tactic' : 'ok',
        }
      }),
      /verification resource limit/,
    )
  }
})
