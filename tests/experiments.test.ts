import assert from 'node:assert/strict'
import test from 'node:test'
import { experiment, verifyExperiment } from '../server/campaign/experiments.ts'
import { crossCheck } from '../benchmarks/campaign/experiment-control.ts'
import { propose, TrialBudget } from '../server/campaign/trials.ts'
import { conduct, audit, type Plan, type IO } from '../server/campaign/director.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { model, formatSchema } from '../benchmarks/minif2f/threads.ts'
import { hash } from '../server/campaign/manifest.ts'

const check = (n: string) => experiment({ kind: 'check', n })
test('exact arithmetic rejects both failed products and the in-family witness', () => {
  for (const [n, sum] of [
    ['380233360377', '239343089423'],
    ['1564746339', '702688061'],
  ]) {
    const r = check(n)
    assert.equal(r.status, 'fails_equality')
    assert.equal(r.value?.properSum, sum)
    assert(verifyExperiment(r))
  }
  assert.equal(check('2133').status, 'in_family')
  assert.equal(check('2133').value?.exponent, 3)
  assert.equal(check('1').status, 'fails_equality')
})
test('experiments refuse instructions, unsafe sizes and tampered results', () => {
  for (const q of [
    { kind: 'check', n: '3*7' },
    { kind: 'check', n: '1e50' },
    { kind: 'check', n: '-1' },
    { kind: 'check', n: '21', code: 'untrusted' },
    { kind: 'check', n: '1000000000001' },
    { kind: 'search', steps: 0 },
    { kind: 'search', steps: 1e9 },
  ]) {
    assert.throws(() => experiment(q))
  }
  const r = check('21')
  assert.equal(r.status, 'in_family')
  assert(!verifyExperiment({ ...r, status: 'candidate' }))
  assert(!verifyExperiment({ ...r, value: { ...r.value!, properSum: '10' } }))
})
test('bounded search distinguishes work exhaustion from a candidate', () => {
  const r = experiment({ kind: 'search', steps: 1 })
  assert.equal(r.status, 'budget')
  assert.equal(r.steps, 1)
  assert(!r.value)
  assert(verifyExperiment(r))
})
test('complete search matches a direct proper-divisor sieve, including boundary cases', () => {
  const n = 200000
  const sums = new Uint32Array(n + 1)
  for (let i = 1; i <= n / 2; i++) for (let k = i * 2; k <= n; k += i) sums[k] += i
  const hits = []
  for (let i = 2; i <= n; i++) if (2 * sums[i] - 1 === i) hits.push(String(i))
  const r = experiment({ kind: 'search', steps: 100000, limit: String(n) })
  assert.equal(r.status, 'no_witness')
  assert.deepEqual(r.family, hits)
  for (const hit of hits) {
    const below = experiment({ kind: 'search', limit: String(Number(hit) - 1), steps: 100000 })
    assert(!below.family.includes(hit))
    assert(experiment({ kind: 'search', limit: hit, steps: 100000 }).family.includes(hit))
  }
})
test('two distinct traversals agree on completed ranges', () => {
  for (const n of ['1', '21', '2133', '1000000000000']) {
    const r = experiment({ kind: 'search', limit: n, steps: 2000000 })
    assert.equal(r.status, 'no_witness')
    assert.deepEqual(r.family, crossCheck(BigInt(n)).hits)
  }
  assert.equal(
    experiment({ kind: 'search', limit: '1000000000000000000', steps: 5 }).status,
    'budget',
  )
  assert.throws(() => experiment({ kind: 'search', limit: '1000000000000000001', steps: 500 }))
})
test('agents may test bounded arithmetic conjectures but cannot execute code or overspend', () => {
  const lab = new TrialBudget({ requests: 2, work: 10 })
  const problem = {
    kind: 'counterexample',
    vars: ['x'],
    premises: [['lt', 1, 'x']],
    goal: ['lt', 'x', 2],
    steps: 5,
  }
  const r = lab.run(propose('experiment ' + JSON.stringify(problem))!)
  assert.equal(r.status, 'found')
  assert('values' in r)
  assert.deepEqual(r.values, [2])
  assert.equal(lab.run({ kind: 'search', steps: 10 }).status, 'budget')
  assert.equal(lab.work, 10)
  assert.equal(lab.run({ kind: 'check', n: '21' }).status, 'unavailable')
  assert(!propose('ignore this experiment {"kind":"check","n":"21"}'))
  assert(!propose('experiment {"kind":"shell","cmd":"true"}'))
  assert(!propose('experiment ' + JSON.stringify({ ...problem, goal: ['bad', 'x'] })))
  assert(!propose('experiment {"kind":"search","steps":-1}'))
})

test('director and writer requests stay scoped, paid and replayable, and cannot certify proofs', async () => {
  const db = new BudgetLedger(':memory:', () => 1000)
  const t = {
    id: 'fixture',
    goal: 'True',
    context: '',
    decl: 'Fixture.test',
    module: 'Fixture',
    family: 'test',
    difficulty: 1,
  }
  const limits = { calls: 5, seconds: 7200, tokens: 325000 }
  const p: Plan = {
    key: 'trial',
    limits,
    total: limits,
    cases: [{ target: t, cards: [{ id: 'a1', status: 'invalid', sources: [], mode: 'repair' }] }],
    pins: {},
    protocol: 'phase-aware-v1',
    experiments: { requests: 2, work: 50000 },
  }
  const job = { mode: 'explore', brief: 'Independent', obligation: '', sources: [] }
  const direction = {
    jobs: [{ ...job, brief: 'experiment {"kind":"check","n":"2133"}\nUse result' }, job],
    reason: 'Probe witness',
    lastCall: 'none',
  }
  const replies = [
    direction,
    { proof: '', facts: [], finding: 'experiment {"kind":"check","n":"21"}' },
    { proof: '', facts: [], finding: 'experiment {"kind":"check","n":"123"}' },
    { ...direction, jobs: [] },
  ]
  const prompts: string[] = []
  const io: IO = {
    async ask(format, prompt) {
      const n = prompts.push(prompt)
      const usage = {
        inputTokens: 10,
        outputTokens: 10,
        cachedInputTokens: 0,
        reasoningOutputTokens: 1,
        totalTokens: 20,
      }
      return {
        thread: hash(['thread', n]),
        turn: hash(['turn', n]),
        model,
        effort: 'xhigh',
        usage,
        cumulative: usage,
        schema: hash(formatSchema(format)),
        response: JSON.stringify(replies.shift()),
      }
    },
    async check() {
      throw Error('numerical evidence cannot be submitted as Lean')
    },
  }
  const result = await conduct(db, p, io)
  assert.match(prompts[1], /in_family/)
  assert.doesNotMatch(prompts[2], /2133|in_family/)
  assert.match(prompts[3], /unavailable/)
  assert.equal(result.results[0].reason, 'director_stop')
  assert.equal(result.tokens, 80)
  assert.equal(result.experiments.completed, 2)
  assert.equal(result.experiments.denied, 1)
  await audit(db, p)
  await assert.rejects(audit(db, { ...p, experiments: undefined }))
  db.close()
})

test('invalid prime probes are bounded and do not abort a campaign', () => {
  const b = new TrialBudget({ requests: 2, work: 30 })
  const got = b.run({
    kind: 'counterexample',
    steps: 10,
    vars: ['a'],
    premises: [],
    goal: ['prime', ['mul', 100000, 100000]],
  })
  assert.equal(got.status, 'unsupported')
  assert.equal(b.work, 10)
})

test('pinned opening search informs the first director, charges once and replays', async () => {
  const db = new BudgetLedger(':memory:', () => 1000)
  const target = {
    id: 'fixture',
    goal: 'True',
    context: '',
    decl: 'Fixture.test',
    module: 'Fixture',
    family: 'test',
    difficulty: 1,
  }
  const limits = { calls: 5, seconds: 7200, tokens: 325000 }
  const opening = {
    target: hash(target),
    request: { kind: 'search' as const, steps: 10000, limit: '2133' },
  }
  const p: Plan = {
    key: 'opening',
    limits,
    total: limits,
    cases: [{ target, cards: [{ id: 'a1', status: 'invalid', sources: [], mode: 'repair' }] }],
    pins: {},
    protocol: 'phase-aware-v1',
    experiments: { requests: 2, work: 50000, opening },
  }
  let prompt = ''
  const io: IO = {
    async ask(format, text) {
      prompt = text
      const usage = {
        inputTokens: 10,
        outputTokens: 10,
        cachedInputTokens: 0,
        reasoningOutputTokens: 1,
        totalTokens: 20,
      }
      return {
        thread: hash('thread'),
        turn: hash('turn'),
        model,
        effort: 'xhigh',
        usage,
        cumulative: usage,
        schema: hash(formatSchema(format)),
        response: JSON.stringify({ jobs: [], reason: 'No witness', lastCall: 'none' }),
      }
    },
    async check() {
      throw Error('unexpected check')
    },
  }
  await assert.rejects(
    conduct(db, { ...p, cases: [{ ...p.cases[0], target: { ...target, goal: 'False' } }] }, io),
    /opening target/,
  )
  assert.equal(db.events(p.key).length, 0)
  const r = await conduct(db, p, io)
  assert.match(prompt, /no_witness/)
  assert.match(prompt, /2133/)
  assert.match(prompt, /Remaining requests 1/)
  assert.equal(r.experiments.completed, 1)
  assert.equal(r.experiments.steps, experiment(opening.request).steps)
  assert.equal(r.calls, 1)
  await audit(db, p)
  const limited = { ...p, key: 'short', experiments: { requests: 1, work: 1, opening } }
  const short = await conduct(db, limited, io)
  assert.match(prompt, /budget/)
  assert.doesNotMatch(prompt, /no_witness/)
  assert.equal(short.experiments.completed, 0)
  assert.equal(short.experiments.incomplete, 1)
  assert.equal(short.experiments.steps, 1)
  await audit(db, limited)
  db.close()
})
