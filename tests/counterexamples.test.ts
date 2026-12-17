import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sha } from '../verifier/official/pins.ts'
import {
  findWitness,
  certificate,
  redirect,
  probe,
  snapshots,
  type Branch,
} from '../server/campaign/counterexamples.ts'
import { adaptiveWitness } from '../server/campaign/counterexample-search.ts'
import { type Target, direct } from '../server/campaign/assembly.ts'
import { soloFirst } from '../server/campaign/solo-first.ts'
import { type Checked } from '../server/campaign/ladder-lean.ts'

const t: Target = { ...soloFirst.target, family: 'test' }
const b: Branch = {
  line: 8,
  vars: ['x', 'y'],
  premises: [
    ['prime', 'x'],
    ['prime', 'y'],
    ['lt', 'x', 'y'],
    ['le', 'y', ['mul', 2, 'x']],
  ],
  goal: ['lt', ['mul', 3, 'x'], ['mul', 2, 'y']],
}
test('bounded search satisfies every local branch condition and negates the actual goal', () => {
  const result = findWitness(b)
  assert.equal(result.status, 'found')
  assert.deepEqual(result.values, [2, 3])
  assert.equal(
    findWitness({ ...b, goal: ['not', ['and', b.premises[0], b.premises[2]]] }).status,
    'found',
  )
  assert.equal(findWitness({ ...b, goal: b.premises[1] }).status, 'no_witness')
  assert.equal(findWitness({ ...b, premises: [...b.premises, b.goal] }).status, 'no_witness')
  assert.equal(
    findWitness({ ...b, premises: [...b.premises, ['lt', 110, 'x']] }).status,
    'no_witness',
  )
  assert.equal(findWitness(b, 1).status, 'budget')
})
test('statements outside the grammar, large inputs and malicious names cannot create certificates', () => {
  for (const candidate of [
    { goal: ['unknown', 'x'] },
    { goal: ['prime', 'missing'] },
    { vars: ['x', 'x'] },
    { vars: ['x\n#eval', 'y'] },
    { goal: ['lt', 'x', -2] },
    { goal: ['prime', true] },
  ]) {
    assert.throws(() =>
      certificate(t, [{ branch: { ...b, ...candidate } as Branch, values: [2, 3] }]),
    )
  }
  assert.throws(() => certificate(t, [{ branch: b, values: [2, 4] }]))
  assert.throws(() => certificate(t, [{ branch: b, values: [3, 5] }]))
})
const script = direct(t, 'intro x y\nhave h : x + 1 < y := by\n  omega\nexact h')
const bad: Checked = {
  worker: 'old',
  source: sha(script),
  ok: false,
  log: 'does not compile\nOMASubmission_3.lean:7:4: error: omega could not prove the goal:',
}
test('only probe an actual located arithmetic rejection in an unchanged script', () => {
  assert(probe(t, script, bad)?.code.includes('ps_snapshot'))
  for (const change of [
    { ok: true },
    { source: 'other' },
    { log: 'unsolved goals' },
    { log: bad.log.replace(':7:', ':8:') },
    { log: bad.log.replace(':4:', ':1:') },
    { log: bad.log + ' maximum number of heartbeats' },
  ])
    assert.equal(probe(t, script, { ...bad, ...change }), null)
})
test('a strategy change requires two distinct accepted checks of the exact certificate', async () => {
  const branch = { ...b, line: 7 }
  const code = certificate(t, [{ branch, values: [2, 3] }])
  const first = { worker: 'a', source: sha(code), ok: true, log: 'checked' }
  const next = { ...first, worker: 'b' }
  const note = redirect(t, [{ branch, values: [2, 3] }], first, next)
  assert.match(note, /x=2.*y=3/)
  assert.match(note, /change strategy/i)
  for (const v of [
    first,
    { ...next, ok: false },
    { ...next, source: 'other' },
    { ...next, log: 'different' },
  ]) {
    assert.throws(() => redirect(t, [{ branch, values: [2, 3] }], first, v))
  }
})
test('reflect only the matching command in the failed file and require the same shifted error', () => {
  const q = probe(t, script, bad)!
  const line = q.code.split('\n').findIndex((l) => l.includes('ps_snapshot; omega')) + 1
  const pos = { line, column: 4 }
  const info = {
    fileName: 'Helper.lean',
    pos,
    severity: 'information',
    data: 'PS_SNAPSHOT ' + JSON.stringify(b),
  }
  const err = {
    ...info,
    severity: 'error',
    pos: { line, column: 4 + 'ps_snapshot; '.length },
    data: 'omega could not prove the goal:',
  }
  const log = (...messages: unknown[]) => messages.map((m) => JSON.stringify(m)).join('\n')
  assert.deepEqual(snapshots(q.code, 1, log(info, err)), [{ ...b, line: 7 }])
  for (const out of [
    log(info),
    log(info, info, err),
    log(info, { ...err, pos }),
    log(info, err, err),
    log({ ...info, fileName: 'Other.lean' }, err),
    log({ ...info, data: 'PS_UNSUPPORTED' }, err),
    log({ ...info, data: 'PS_SNAPSHOT ' + JSON.stringify({ ...b, goal: ['unknown', 'x'] }) }, err),
  ])
    assert.deepEqual(snapshots(q.code, 1, out), [])
  assert.throws(() => snapshots(q.code, 0, log(info, err)))
})
test('Nat arithmetic, alternate lower bounds and non-prime contexts do not rely on remembered tuples', () => {
  const other: Branch = {
    line: 14,
    vars: ['k'],
    premises: [
      ['and', ['lt', 36, 'k'], ['prime', 'k']],
      ['ne', 'k', 37],
      ['eq', ['sub', 2, 'k'], 0],
      ['eq', ['mod', 'k', 0], 'k'],
      ['eq', ['div', 'k', 0], 0],
      ['or', ['eq', ['div', 'k', 2], 20], 'False'],
    ],
    goal: ['le', 'k', 40],
  }
  const result = findWitness(other)
  assert.equal(result.status, 'found')
  assert.deepEqual(result.values, [41])
  const source = certificate(t, [{ branch: other, values: result.values }])
  assert.match(source, /Nat.Prime 41/)
  assert.match(source, /¬ \(41 ≤ 40\)/)
  assert.equal(
    findWitness({
      ...other,
      premises: [
        ['eq', 'k', 1],
        ['prime', 'k'],
      ],
      goal: 'False',
    }).status,
    'no_witness',
  )
  assert.equal(
    findWitness({ ...other, premises: [['prime', ['mul', 'k', 100000]]] }).status,
    'budget',
  )
  assert.throws(() => findWitness({ ...other, vars: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }))
  assert.throws(() => findWitness({ ...other, goal: ['lt', 'k', 100001] }))
})
test('compare bounded search against exhaustive enumeration on a grid of prime interval claims', () => {
  // Independent oracle over the entire small domain. Both directions, boundary
  // equalities and impossible premises occur without using any campaign data.
  const primes = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61]
  let found = 0,
    absent = 0
  for (const floor of [0, 7, 16, 37, 60])
    for (const width of [1, 2, 3, 5, 10])
      for (const scale of [2, 3, 4, 5]) {
        const branch: Branch = {
          line: 1,
          vars: ['a', 'b'],
          premises: [
            ['prime', 'a'],
            ['prime', 'b'],
            ['lt', floor, 'a'],
            ['lt', 'a', 'b'],
            ['le', 'b', ['add', 'a', width]],
          ],
          goal: ['lt', ['mul', scale, 'a'], ['mul', 2, 'b']],
        }
        const oracle = primes.flatMap((a) =>
          primes
            .filter((b) => floor < a && a < b && b - a <= width && scale * a >= 2 * b)
            .map((b) => [a, b]),
        )[0]
        const r = findWitness(branch)
        const expanded = adaptiveWitness({
          ...branch,
          premises: [...branch.premises, ['le', 'b', 64]],
        })
        assert.equal(expanded.status, r.status)
        if (expanded.status === 'found') assert.deepEqual(expanded.values, oracle)
        if (oracle) {
          assert.equal(r.status, 'found')
          assert.deepEqual(r.values, oracle)
          found++
        } else {
          assert.equal(r.status, 'no_witness')
          absent++
        }
      }
  assert(found > 0 && absent > 0 && found + absent === 100)
})

test('counterexamples to a contradiction redirect witness selection explicitly', () => {
  const witnesses = [{ branch: { ...b, goal: 'False' }, values: [2, 3] }]
  const first = { worker: 'a', source: sha(certificate(t, witnesses)), ok: true, log: 'checked' }
  const message = redirect(t, witnesses, first, { ...first, worker: 'b' })
  assert.match(message, /contradiction does not follow/)
  assert.match(message, /stronger interval/)
  assert.match(message, /original theorem remains undecided/)
})
