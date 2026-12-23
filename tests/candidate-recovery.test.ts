import { hyperperfectBody } from '../server/campaign/hyperperfect-proof.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { study } from '../benchmarks/campaign/structure-study.ts'
import { probe, type PendingValidation } from '../server/campaign/structure.ts'
import { recoverCandidate, checkTree } from '../server/campaign/candidate-recovery.ts'
import { replayStudy, verifyRecovery } from '../benchmarks/campaign/structural-recovery.ts'
import { hash } from '../server/campaign/manifest.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import { direct } from '../server/campaign/assembly.ts'

const pending: PendingValidation[] = []
const baseline = study(1, 317, (row) => pending.push(row))
const control = pending[0]
const noLargePrimes = () => assert.fail('Small controls need no external certificates')

test('recover a real interrupted equality without counting an in-family example as a proof', () => {
  assert.equal(pending.length, 1)
  const result = recoverCandidate(control, noLargePrimes)
  assert.equal(result.status, 'family')
  assert.equal(result.properSum, '11')
  assert.equal(result.divisors, 4)
  assert.deepEqual(study(1, 317), baseline)
  assert.equal(control.status, 'unverified')
})

test('reject a composite family lookalike and wrong product, arithmetic or shape', () => {
  // 3² × 25 passes the formal geometric product identity if 25 is treated as prime.
  for (const row of [
    {
      ...control,
      n: '225',
      factors: [
        ['3', 2],
        ['25', 1],
      ],
    },
    { ...control, n: '22' },
    {
      ...control,
      n: '33',
      factors: [
        ['3', 1],
        ['11', 1],
      ],
    },
    {
      ...control,
      n: '21',
      factors: [
        ['7', 1],
        ['3', 1],
      ],
    },
    {
      ...control,
      factors: [
        ['3', 1],
        ['7\nend', 1],
      ],
    },
    { ...control, request: { ...control.request, powers: [2] } },
  ])
    assert.equal(recoverCandidate(row, noLargePrimes).status, 'invalid')
})

test('Lucas certificates must close every dependency and prove every required order', () => {
  const cert = { p: '1009', a: '11', factors: ['2', '2', '2', '2', '3', '3', '7'] }
  assert.equal(checkTree([1009n], [cert]).length, 1)
  for (const tree of [
    [],
    [cert, cert],
    [{ ...cert, a: '1' }],
    [{ ...cert, a: '2' }],
    [{ ...cert, factors: ['1008'] }],
    [{ ...cert, factors: ['2', '7'] }],
    [{ ...cert, p: '1009\n' }],
  ]) {
    assert.throws(() => checkTree([1009n], tree))
  }
})

test('restore interrupted rows from the same search and stop on control or digest drift', () => {
  const orig = hash(baseline)
  const result = replayStudy(orig, 1, 317)
  assert.deepEqual(result.pending, pending)
  assert.throws(() => replayStudy('0'.repeat(64), 1, 317), /survey/)
})

const t = {
  id: 'Fixture',
  module: 'Fixture',
  decl: 'Fixture',
  family: 'test',
  context: '',
  goal: 'True',
  difficulty: 1,
}
const proof = direct(t, 'trivial')
test('credit requires the original byte stream, fresh workers and a failed deletion', async () => {
  for (const fault of [
    '',
    'same worker',
    'changed bytes',
    'missing receipt',
    'wrong target',
    'accepted deletion',
    'timeout',
    'wrong pins',
    'changed archive',
  ]) {
    let count = 0
    const stages: boolean[] = []
    const run = () =>
      verifyRecovery(
        t,
        proof,
        () => (fault === 'changed archive' ? proof + ' ' : proof),
        async (q, fresh) => {
          stages.push(!!fresh)
          count++
          const worker = fault === 'same worker' ? 'old' : 'worker' + count
          const source = fault === 'changed bytes' ? sha('other') : sha(q.code)
          const log = "'OMA.solution' depends on axioms: [propext, Classical.choice, Quot.sound]"
          if (count === 4 && fault !== 'accepted deletion') {
            assert.equal(q.code, direct(t, 'skip'))
            return {
              ok: false,
              worker,
              source,
              log: fault === 'timeout' ? 'timeout' : 'unsolved goals',
            }
          }
          const receipt = {
            ...versions,
            checker: fault === 'wrong pins' ? 'old' : versions.checker,
            sha256: source,
            verdict: {
              verdict: 'accepted',
              ok: true,
              errors: [],
              reason: 'ok',
              problem: t.id,
              imports: t.module,
              theorem: 'OMA.solution',
              target: 'type_of% @' + (fault === 'wrong target' ? 'Wrong' : t.id),
              file: 'proofs/Fixture.lean',
              log: 'OMA guard: ok\nOMA_AUDIT_' + String(count).padStart(32, '0') + '\n' + log,
            },
          }
          return {
            ok: true,
            worker,
            source,
            log,
            receipt: fault === 'missing receipt' ? undefined : receipt,
          }
        },
      )
    if (fault) await assert.rejects(run)
    else {
      await run()
      assert.deepEqual(stages, [false, true, true, true])
    }
  }
})

test('a larger interrupted family member needs a complete certificate and remains in family', () => {
  const request = { ...control.request, three: [8, 8] as [number, number], steps: 10000 }
  const full = probe(request)
  const leads: PendingValidation[] = []
  probe({ ...request, steps: full.steps - 1 }, undefined, undefined, (row) => leads.push(row))
  assert.equal(leads.length, 1)
  const [lead] = leads
  assert.equal(recoverCandidate(lead, () => null).status, 'uncertified')
  assert.throws(() => recoverCandidate(lead, () => []))
  const result = recoverCandidate(lead, (bases) => {
    assert.deepEqual(bases, ['19681'])
    return [{ p: '19681', a: '11', factors: ['2', '2', '2', '2', '2', '3', '5', '41'] }]
  })
  assert.equal(result.status, 'family')
  assert.equal(result.divisors, 18)
  assert.equal(result.n, full.family[0])
})

test('powers use cancellation for each base without guessing a divisor sum with omega', () => {
  const body = hyperperfectBody(
    [
      ['3', 4],
      ['7', 2],
      ['13', 1],
    ],
    [],
  )
  assert.match(body, /Nat.eq_of_mul_eq_mul_left .*0 < 2.*2 \* 121 \+ 1/)
  assert.match(body, /Nat.eq_of_mul_eq_mul_left .*0 < 6.*6 \* 57 \+ 1/)
  assert.match(body, /let n : ℕ := p0\^4\*p1\^2\*p2/)
  assert.match(body, /\.pow_right 2/)
})
