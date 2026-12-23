import { cycles, byMultiplicity, probe, synthesize } from '../server/campaign/structure.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { TrialBudget, propose } from '../server/campaign/trials.ts'
import { control } from '../benchmarks/campaign/structure-control.ts'
import {
  study,
  summaryCard,
  certificates,
  certificateQueries,
} from '../benchmarks/campaign/structure-study.ts'

const base = {
  kind: 'shape' as const,
  three: [1, 21] as [number, number],
  powers: [1],
  width: 80,
  steps: 1000000,
}
test('algebraic closure recovers family controls including one above the original range', () => {
  const r = probe(base)
  assert.equal(r.status, 'no_witness')
  assert.deepEqual(r.family, [
    '21',
    '2133',
    '19521',
    '176661',
    '129127041',
    '328256967373616371221',
  ])
  assert.equal(r.truncated, 0)
})
test('shape synthesis distinguishes modular impossibility from an incomplete interval', () => {
  const a = probe({ ...base, powers: [1, 1] })
  assert.equal(a.status, 'excluded')
  assert.equal(a.excluded[3], 21)
  const b = probe({ ...base, three: [8, 9], powers: [1, 1, 1], width: 4 })
  assert.equal(b.status, 'window')
  assert(b.truncated > 0)
  const c = probe({ ...base, steps: 2 })
  assert.equal(c.status, 'budget')
  assert.equal(c.steps, 2)
  const d = synthesize(3, 2000000)
  assert.equal(d.tests.length, 14)
  assert(d.tests.some((t) => t.result.status === 'excluded'))
  assert(d.tests.some((t) => t.result.family.length > 0))
  assert(d.steps <= 2000000)
})
test('model can allocate a shape test, never inject code or overdraw the campaign', () => {
  const lab = new TrialBudget({ requests: 2, work: 20 })
  const q = propose('experiment ' + JSON.stringify(base))
  assert(q)
  assert.equal(lab.run(q).status, 'budget')
  assert.equal(lab.work, 20)
  assert.equal(lab.run(q).status, 'unavailable')
  for (const bad of [
    { powers: [0] },
    { three: [5, 1] },
    { width: 1e9 },
    { code: 'arbitrary' },
    { powers: [-1] },
    { steps: 1e9 },
  ]) {
    assert.equal(propose('experiment ' + JSON.stringify({ ...base, ...bad })), null)
  }
})
test('unbounded-size coverage separates full exhaustion, family controls and budget stops', () => {
  for (const k of [1, 2, 4, 6]) {
    const a = byMultiplicity(k, 2000000),
      b = control(k, 2000000)
    assert.equal(a.status, 'complete')
    assert.equal(b.status, 'complete')
    assert.deepEqual(a.hits, b.hits)
    assert.deepEqual(
      a.hits,
      ['21', '2133', '19521', '176661'].filter((_, i) => [2, 4, 5, 6][i] <= k),
    )
  }
  for (const run of [byMultiplicity, control]) {
    const c = run(7, 20)
    assert.equal(c.status, 'budget')
    assert.equal(c.steps, 20)
  }
})
test('the sealed study includes incomplete branches and refuses to summarize a failed control', () => {
  const result = study(4, 1000000)
  const card = summaryCard(result)
  assert.match(card.feedback!, /multiplicity/)
  assert.throws(() => summaryCard({ ...result, control: { ...result.control, status: 'budget' } }))
  assert.throws(() => summaryCard({ ...result, control: { ...result.control, hits: [] } }))
  assert(
    result.survey.tests.some((t) => t.result.status === 'budget' || t.result.status === 'window'),
  )
})

test('infer repeating exponent constraints from the divisor-sum recurrence', () => {
  const c = cycles()
  assert.equal(c.period, 6)
  assert.equal(c.start, 0)
  for (let e = 1; e <= 100; e++) {
    const row: number[] = c.rows[e % c.period]
    const expected = [1, 2].map((p) => {
      let s = 1
      for (let j = 0; j < e; j++) s = (s * p + 1) % 3
      return s
    })
    assert.deepEqual(row, expected)
  }
  assert.deepEqual(c.rows[5], [0, 0])
  assert.deepEqual(c.rows[1], [2, 0])
})

test('only modularly excluded shapes yield finite Lean obligations, never windows', () => {
  const s = study(4, 1000000)
  const claims = certificates(s)
  assert(claims.some((c) => c.powers.join(',') === '1,1'))
  assert(!claims.some((c) => c.powers.join(',') === '1'))
  assert(claims.every((c) => c.fact.includes('Fin 3')))
  assert.deepEqual(certificates({ ...s, survey: { steps: 0, tests: [] } }), [])
})

test('batched modular check and deletion control share the same exact proposition', () => {
  const t = {
    id: 'fixture',
    goal: 'True',
    context: '',
    decl: 'Fixture.test',
    module: 'Fixture',
    family: 'test',
    difficulty: 1,
  }
  const s = study(4, 1000000)
  const { positive, negative, count } = certificateQueries(t, s)
  assert.equal(count, certificates(s).length)
  assert.equal(positive.code.split(' := by')[0], negative.code.split(' := by')[0])
  assert(positive.code.includes('all_goals decide'))
  assert(!negative.code.includes('decide'))
  assert.equal(positive.kind, 'helper')
})

test('a work cap inside validation preserves the unverified tuple without changing the verdict', () => {
  const request = { ...base, three: [1, 1] as [number, number] }
  const complete = probe(request)
  const short = { ...request, steps: complete.steps - 1 }
  const pending: unknown[] = []
  const record = (row: unknown) => pending.push(row)
  const r = probe(short, undefined, undefined, record)
  assert.deepEqual(r, probe(short))
  assert.equal(r.status, 'budget')
  assert.equal(r.candidate, undefined)
  assert.deepEqual(r.family, [])
  assert.equal(pending.length, 1)
  assert.deepEqual(pending[0], {
    request: short,
    steps: short.steps,
    n: '21',
    factors: [
      ['3', 1],
      ['7', 1],
    ],
    status: 'unverified',
  })
  probe({ ...short, steps: 1 }, undefined, undefined, record)
  probe(request, undefined, undefined, record)
  assert.equal(pending.length, 1)
})

test('observing incomplete validations leaves the sealed survey unchanged', () => {
  const pending: unknown[] = []
  const withObserver = study(1, 317, (row) => pending.push(row))
  assert.deepEqual(withObserver, study(1, 317))
  assert.equal(pending.length, 1)
  assert.equal(withObserver.survey.tests.at(-1)?.result.status, 'budget')
})
