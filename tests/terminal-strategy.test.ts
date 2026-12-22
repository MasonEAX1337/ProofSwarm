import assert from 'node:assert/strict'
import test from 'node:test'
import { TrialBudget } from '../server/campaign/trials.ts'
import { probe } from '../server/campaign/structure.ts'
import { scan } from '../server/campaign/terminal-strategy.ts'

const base = { kind: 'shape', three: [4, 4], powers: [1, 1, 1], width: 12000, steps: 1000000 }
const lab = (requests = 2, work = 1000000) =>
  new TrialBudget({ policy: 'adaptive-v1', requests, work })
test('exact large constants survive admission without raising expression or primality limits', () => {
  const b = lab()
  const problem = {
    kind: 'counterexample',
    vars: ['d'],
    premises: [['eq', 'd', 3]],
    goal: ['eq', ['mod', 400000000003, 'd'], 0],
    steps: 50,
  }
  const got = b.run(problem)
  assert.equal(got.status, 'found')
  assert.deepEqual('values' in got && got.values, [3])
  assert.equal(b.work, got.steps)
  assert.equal(b.run({ ...problem, goal: ['prime', 400000000003] }).status, 'unsupported')
  assert.equal(b.count, 2)
  assert.throws(() => lab().run({ ...problem, goal: ['prime', 2 ** 53] }))
  assert.throws(() =>
    lab().run({ ...problem, premises: Array(40).fill(['eq', Number.MAX_SAFE_INTEGER, 'd']) }),
  )
})

test('identical bounded terminal intervals produce exactly the same ordered integral pairs', () => {
  let hits = 0
  for (let a = 1n; a <= 18n; a++)
    for (let b = 2n; b <= 70n; b += 2n) {
      const start = b / a + 1n
      const stop = start + 113n
      const actual: bigint[] = []
      scan(
        'pairs',
        a,
        b,
        start,
        stop,
        () => {},
        (p) => {
          actual.push(p)
        },
      )
      const expected: bigint[] = []
      for (let p = start; p <= stop; p++) {
        const d = a * p - b,
          n = b * (p + 1n) - 1n
        if (p % 6n === 1n && n % d === 0n && n / d > p) expected.push(p)
      }
      hits += expected.length
      assert.deepEqual(actual, expected)
      const other: bigint[] = []
      scan(
        'residue',
        a,
        b,
        start,
        stop,
        () => {},
        (p) => {
          other.push(p)
        },
      )
      assert.deepEqual(other, expected)
    }
  assert(hits > 0)
})

test('compare once, preserve scope and include sampling cost even on an interrupted search', () => {
  const b = lab(),
    q = probe(base),
    r = b.run(base)
  assert('strategy' in r && r.strategy)
  assert.equal(r.status, q.status)
  assert.equal(r.truncated, q.truncated)
  assert.deepEqual(r.family, q.family)
  assert.equal(r.strategy.selected, 'residue')
  assert.equal(r.strategy.residueSteps, r.strategy.pairSteps)
  assert(r.strategy.directSteps > r.strategy.pairSteps)
  assert(r.steps < q.steps)
  assert.equal(b.work, r.steps)
  const tiny = lab(1, r.strategy.at + 2)
  assert.equal(tiny.run(base).status, 'budget')
  assert.equal(tiny.work, r.strategy.at + 2)
  assert.equal(tiny.run(base).status, 'unavailable')
  const limited = lab().run({ ...base, steps: r.steps })
  assert.equal(limited.status, 'no_witness')
  assert.equal(probe({ ...base, steps: r.steps }).status, 'budget')
})
test('narrow, truncated, offset and ineligible cases preserve direct coverage', () => {
  for (const options of [
    { width: 10 },
    { powers: [1] },
    { powers: [2, 1] },
    { width: 100, offset: 4 },
    { three: [4, 6], width: 400 },
  ]) {
    const shape = { ...base, ...options }
    const expected = probe(shape),
      r = lab().run(shape)
    assert('strategy' in r && r.strategy)
    if (options.width === 10 || options.powers) assert.equal(r.strategy.selected, 'direct')
    assert.equal(r.status, expected.status)
    assert.equal(r.truncated, expected.truncated)
    assert.deepEqual(r.excluded, expected.excluded)
    assert.deepEqual(r.family, expected.family)
    assert.deepEqual(r.candidate, expected.candidate)
  }
})

test('reserved requests cannot silently round fractional literals or bypass the slots', () => {
  const b = lab(1)
  const bad =
    'experiment {"kind":"counterexample","vars":["d"],"premises":[],"goal":["eq","d",9007199254740990.9],"steps":10}'
  const result = b.submit(b.read(bad)!)
  assert.equal(result.status, 'unsupported')
  assert.match('diagnostic' in result ? (result.diagnostic ?? '') : '', /safe integer/)
  assert.equal(b.submit(b.read('experiment {')!).status, 'unavailable')
  assert.equal(b.count, 1)
  assert.equal(b.work, 0)
  assert.equal(b.read('A note about experiment {}'), null)
})

test('the offline comparison accounts for all arms and abstains on exhausted budgets', async () => {
  const { compare } = await import('../benchmarks/campaign/terminal-evaluation.ts')
  const full = compare(base, 1)
  assert.equal(full.verdict, 'same_scope')
  assert.equal(full.arms.adaptive.status, 'no_witness')
  assert.equal(full.arms.direct.truncated, 0)
  assert.equal(full.arms.adaptive.steps, lab().run(base).steps)
  const partial = compare({ ...base, width: 120 }, 1)
  assert.equal(partial.verdict, 'same_scope')
  assert.equal(partial.arms.adaptive.status, 'window')
  const short = compare({ ...base, steps: 2 }, 1)
  assert.equal(short.verdict, 'unresolved')
  const gain = compare({ ...base, steps: full.arms.adaptive.steps }, 1)
  assert.equal(gain.verdict, 'more_coverage')
})

test('promotion requires coverage or repeatable savings against every matched simple method', async () => {
  const { recommend } = await import('../benchmarks/campaign/terminal-evaluation.ts')
  const list = (v: number) => Array(8).fill(v)
  const tied = { direct: list(12), residue: list(12), pairs: list(12), adaptive: list(12) }
  assert.equal(recommend('unresolved', tied), 'abstain')
  assert.equal(recommend('same_scope', tied), 'direct')
  assert.equal(recommend('more_coverage', tied), 'adaptive')
  assert.equal(recommend('same_scope', { ...tied, adaptive: list(6) }), 'adaptive')
  assert.equal(recommend('same_scope', { ...tied, pairs: [1, 1, 1, 1, 1, 20, 20, 20] }), 'direct')
  assert.equal(recommend('same_scope', { ...tied, pairs: list(5), residue: list(5.1) }), 'residue')
  assert.equal(recommend('same_scope', { ...tied, pairs: list(3), residue: list(5) }), 'pairs')
})
