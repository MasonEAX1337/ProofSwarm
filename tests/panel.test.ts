import { test } from 'node:test'
import assert from 'node:assert/strict'
import { design, compare, audit } from '../benchmarks/team/panel.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import { replayDecisions } from '../benchmarks/team/decisions.ts'
import { compose } from '../server/lemmas.ts'
import { teamSearch } from '../server/team.ts'
import { createRun } from '../server/runner.ts'

const input = {
  name: 'fixture',
  seed: 'study',
  model: 'fixture',
  effort: 'medium',
  minutes: 10,
  budget: 6,
  tokenLimit: 1000,
  targets: [{ problem: 'OeisA158110.a_0', definitions: '' }],
}

test('reverse matched orders, pair repetitions by target and detect missing or duplicate results', () => {
  const targets = Array.from({ length: 5 }, (_, i) => ({ problem: 'test' + i, definitions: '' }))
  const p = design({ ...input, targets })
  assert.deepEqual(p, design({ ...input, targets }))
  assert.equal(p.maximumCalls, 300)
  const first = p.rows.filter((r) => r.repetition === 1)
  assert.equal(new Set(first.filter((_, i) => i % 5 === 0).map((r) => r.condition)).size, 5)
  for (const t of targets) {
    const arms = p.rows.filter((r) => r.config.problem === t.problem).map((r) => r.condition)
    assert.deepEqual(arms.slice(0, 5), arms.slice(5).reverse())
  }
  const synthetic = p.rows.map((r) => ({
    problem: r.config.problem,
    repetition: r.repetition,
    condition: r.condition,
    solved: r.condition === 'adaptive',
    calls: 6,
    tokens: 60,
    cached: 24,
    output: 12,
    modelMs: 50,
    observedModelCalls: 0,
    observedEffortCalls: 0,
    wallMs: 100,
    lemmas: 0,
    reused: 0,
    invalid: 0,
    duplicates: 0,
    decisions: {
      branches: [6],
      changes: 0,
      credits: [],
      plannedSteps: 0,
      invalidPlan: false,
      blocked: 0,
      restored: 0,
      transferred: 0,
    },
  }))
  const result = compare(p, synthetic)
  assert.equal(result.contrasts[0].wins, 10)
  assert.deepEqual(result.contrasts[0].interval95, [1, 1])
  assert.deepEqual(result.contrasts[1].interval95, [0, 0])
  assert.throws(() => compare(p, synthetic.slice(1)))
  assert.throws(() => compare(p, [synthetic[1], ...synthetic.slice(1)]))
  assert.throws(() => design({ ...input, targets: [targets[0], targets[0]] }))
  const memory = design({ ...input, targets, snapshot: { name: 'frozen', sha256: 'a'.repeat(64) } })
  assert.equal(memory.rows.length, 20)
  for (const { condition, config } of memory.rows) {
    assert.equal(config.arm, 'adaptive')
    assert.equal(!!config.snapshot, condition === 'warm')
    if (condition === 'warm') assert.equal(config.panel?.length, 5)
  }
})

test('audit real team journals from a stub provider and refuse changes to history, settings and costs', async () => {
  const plan = design(input)
  const files = new Map<string, string>()
  for (const { config: c } of plan.rows) {
    const raw = JSON.stringify(c)
    files.set(c.name + '.json', raw)
    const events: object[] = [
      { config: sha(raw), pins: versions, cli: 'fixture', docker: 'offline', revision: 'test' },
    ]
    const r = createRun({
      problem: c.problem,
      budget: c.budget,
      engine: 'proof',
      agents: c.arm === 'single' ? 1 : 3,
      policy: c.arm === 'single' || c.arm === 'independent' ? c.arm : 'adaptive',
      minutes: c.minutes,
    })
    await teamSearch(
      r,
      {
        arm: c.arm,
        tokenLimit: c.tokenLimit,
        definitions: c.definitions,
        settings: { model: c.model, effort: c.effort },
      },
      {
        append: (e) => events.push(e),
        propose: async () => ({
          response: '{}',
          metadata: {
            tokens: 15,
            cached: 5,
            output: 2,
            observedModel: null,
            observedEffort: 'medium',
          },
        }),
        prove: async () => assert.fail('Unexpected worker'),
        finish: async () => assert.fail('Unexpected checker'),
      },
    )
    files.set(c.name + '.jsonl', events.map((e) => JSON.stringify(e)).join('\n'))
  }
  const load = (f: string) => files.get(f)!
  const rows = audit(plan.rows, load)
  assert.equal(rows.length, 10)
  assert.ok(rows.every((r) => r.tokens === 90 && !r.solved && r.invalid === 6))
  const total = compare(plan, rows).totals.adaptive
  assert.equal(total.tokensPerSuccess, null)
  assert.deepEqual([total.tokens, total.cached, total.output], [180, 60, 24])
  assert.deepEqual([total.observedModelCalls, total.observedEffortCalls], [0, 12])
  assert.ok(total.modelMs >= 0 && total.wallMs >= total.modelMs)
  const path = plan.rows[0].config.name + '.jsonl'
  const original = load(path)
  for (const change of [
    '"score":0',
    '"promptVersion":"focused-1"',
    '"deps":[]',
    '"credits":[',
    '"history":[]',
    '"tokens":15',
    '"effort":"medium"',
    '"type":"end"',
  ]) {
    assert.ok(original.includes(change))
    files.set(path, original.replace(change, '"modified":true'))
    assert.throws(() => audit(plan.rows, load))
  }
  for (const change of [
    { cached: 14 },
    { output: -1 },
    { observedModel: 'other' },
    { observedEffort: 'low' },
  ]) {
    const journal = original.split('\n').map((line) => JSON.parse(line))
    Object.assign(journal.find((e) => e.type === 'usage').metadata, change)
    files.set(path, journal.map((e) => JSON.stringify(e)).join('\n'))
    assert.throws(() => audit(plan.rows, load))
  }
  // A changed prompt must fail even if the reservation and trial agree.
  const prompt = JSON.parse(original.split('\n')[2]).input
  files.set(path, original.replaceAll(prompt, 'f'.repeat(64)))
  assert.throws(() => audit(plan.rows, load))
})

test('replay charges a repeated failed subgoal and records its blocked descendant', async () => {
  const run = createRun({
    problem: input.targets[0].problem,
    engine: 'proof',
    policy: 'adaptive',
    agents: 3,
    budget: 5,
    minutes: 10,
  })
  const options = {
    arm: 'adaptive',
    settings: { model: 'fixture', effort: 'low' },
    tokenLimit: 500,
    definitions: '',
  } as const
  const events: Record<string, any>[] = [{}]
  const graph = {
    steps: [
      { key: 'h1', statement: '∀ n : ℕ, n + 0 = n', needs: [] },
      { key: 'h2', statement: '∀ n : ℕ, n + 0 + 0 = n', needs: ['h1'] },
    ],
    roots: ['h2'],
  }
  await teamSearch(run, options, {
    append: (e) => events.push(e),
    propose: async (prompt, schema) => {
      const planner = prompt.includes('Propose a small acyclic graph')
      if (!planner) assert.equal((schema as any).properties.proof.pattern, '\\S')
      return {
        response: JSON.stringify(planner ? graph : { proof: 'skip', note: '' }),
        metadata: { tokens: 10 },
      }
    },
    prove: async () => ({ ok: false, log: 'unsolved' }),
    finish: async (r, library, deps, proof) => ({
      ok: false,
      log: 'unsolved',
      receipt: undefined,
      code: compose(r, library, deps, proof),
      ablations: [],
    }),
  })
  const metrics = replayDecisions(run, options, events)
  assert.equal(metrics.plannedSteps, 2)
  assert.equal(metrics.blocked, 1)
  assert.deepEqual(metrics.credits, [0, 0, -1, 0, -1])
  const repair = events.find((e) => e.role === 'Repairer')
  assert.ok(repair)
  repair.deps = ['extra']
  assert.throws(() => replayDecisions(run, options, events))
  repair.deps = []
  events.find((e) => e.trial?.final)!.trial.final.code = 'changed'
  assert.throws(() => replayDecisions(run, options, events))
})
