import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRun } from '../server/runner.ts'
import { decision, teamSearch, checkPlan, type Arm, type Trial } from '../server/team.ts'
import { symbolFor, type Lemma } from '../server/lemmas.ts'
import { inspectOfficial } from '../server/mathlib.ts'

const settings = { model: 'fixture', effort: 'low' } as const
const graph = { steps: [{ key: 'h1', needs: [], statement: '∀ n : ℕ, n + 0 = n' }], roots: ['h1'] }
const rejected = { ok: false, log: 'failure', receipt: undefined, code: 'test', ablations: [] }
async function simulate(arm: Arm, tokenLimit = 1000, invalid = false, large = false) {
  const r = createRun({
    problem: 'OeisA158110.a_0',
    budget: 6,
    minutes: 5,
    engine: 'proof',
    agents: arm === 'single' ? 1 : 3,
    policy: arm === 'single' || arm === 'independent' ? arm : 'adaptive',
  })
  const prompts: string[] = []
  const entries: object[] = []
  const result = await teamSearch(
    r,
    { arm, settings, definitions: '', tokenLimit },
    {
      append: (e) => entries.push(e),
      propose: async (prompt, schema) => {
        prompts.push(prompt)
        const plan = prompt.includes('Propose a small acyclic graph')
        if (plan) {
          const packet = JSON.parse(prompt.split('\n').at(-1)!)
          assert.equal(packet.maxSteps, 4)
          assert.partialDeepStrictEqual(schema, {
            properties: {
              steps: { maxItems: packet.maxSteps },
              roots: { maxItems: packet.maxSteps },
            },
          })
        }
        return {
          metadata: { tokens: 10 },
          response: plan
            ? JSON.stringify(invalid ? {} : graph)
            : JSON.stringify({
                proof: large && prompts.length === 3 ? 'skip\n'.repeat(99) : 'skip',
                note: '',
              }),
        }
      },
      prove: async (target, claim) => {
        const lemma = {
          ...claim,
          id: 'fixture',
          origin: target.id,
          module: target.official!.module,
          symbol: symbolFor(claim.statement),
          receipt: {},
        } as Lemma
        return { ok: true, log: 'checked', receipt: lemma.receipt, lemma }
      },
      finish: async (run, library) => {
        if (!library.length || prompts.length < 4) return rejected
        const t = run.target
        const code = 'test'
        const accepted = inspectOfficial(t, code, 0, {
          verdict: 'accepted',
          reason: 'fixture',
          log:
            'OMA guard: ok\nOMA_AUDIT_' +
            'a'.repeat(32) +
            "\n'OMA.solution' depends on axioms: [propext]",
          problem: t.id,
          file: 'proofs/' + t.id + '.lean',
          ok: true,
          errors: [],
          theorem: 'OMA.solution',
          imports: t.official!.module,
          target: t.official!.target,
        })
        return {
          ...accepted,
          code,
          ablations: [
            {
              id: library[0].id,
              omitted: [library[0].id],
              required: true,
              ok: false,
              log: 'fixture',
              sha256: 'fixture',
            },
          ],
        }
      },
    },
  )
  return { result, prompts, entries }
}
test('planner and repairs are budgeted and only required checked helpers earn reuse', async () => {
  const { result, prompts } = await simulate('adaptive')
  assert.equal(prompts.length, 4)
  assert.equal(result.tokens, 40)
  assert.equal(result.solved, true)
  assert.deepEqual(result.credits, [0, 5, 0, 10])
  assert.equal(result.history[3].branch, 1)
  assert.equal(result.history[1].role, 'Prover')
  assert.ok(prompts[2].includes(symbolFor(graph.steps[0].statement)))
  assert.equal((await simulate('collaborative')).result.history[3].branch, 0)
  const bad = await simulate('adaptive', 1000, true)
  assert.equal(bad.result.history[0].outcome, 'invalid')
  assert.equal(bad.result.history[1].role, 'Explorer')
  assert.equal(bad.result.history[2].role, 'Repairer')
  assert.equal(bad.result.history.at(-1)?.role, 'Synthesizer')
  assert.equal(bad.result.tokens, 60)
  assert.equal((await simulate('adaptive', 15)).prompts.length, 2)
})
test('overlong inlined proposals consume their slot and permit an ordinary repair', async () => {
  const { result, entries, prompts } = await simulate('adaptive', 1000, false, true)
  const third = result.history[2]
  assert.equal(third.outcome, 'invalid')
  assert.equal(third.proof, undefined)
  assert.match(third.log!, /at most 100 lines/)
  assert.equal(result.tokens, 40)
  assert.ok(result.solved)
  assert.match(prompts[3], /at most 100 lines/)
  assert.ok(!entries.some((e) => 'type' in e && e.type === 'fault'))
})

test('five-arm protocol separates private, failure sharing and lemma search', async () => {
  for (const arm of ['single', 'independent', 'diagnostics'] as const) {
    const { prompts, result } = await simulate(arm)
    assert.equal(result.solved, false)
    assert.ok(result.history.every((t) => !t.lemma))
    assert.equal(prompts[1].includes('failure'), arm !== 'independent')
    assert.ok(prompts[3].includes('failure'))
    assert.equal(result.history.length, 6)
  }
})

test('restored facts and the graph together fit in a single checked certificate', () => {
  const r = createRun({
    problem: 'OeisA158110.a_0',
    engine: 'proof',
    policy: 'adaptive',
    agents: 3,
    minutes: 60,
    budget: 12,
  })
  const steps = Array.from({ length: 8 }, (_, i) => ({
    key: 'h' + (i + 1),
    statement: '∀ n : ℕ, n ≤ n + ' + (i + 1),
    needs: [],
  }))
  const proposal = { steps, roots: steps.map((s) => s.key) }
  const restored = [{ statement: '∀ n : ℕ, 0 ≤ n' }] as Lemma[]
  assert.throws(() => checkPlan(proposal, r, 12, restored), /Too many helpers/)
  assert.equal(
    checkPlan(proposal, r, 12, [{ statement: steps[0].statement } as Lemma]).steps.length,
    8,
  )
})

test('discarded provider responses stop the run and retain only safe usage evidence', async () => {
  const { inferenceMetadata } = await import('../server/adapters.ts')
  const turn = JSON.stringify({
    type: 'turn.completed',
    usage: { input_tokens: 11, output_tokens: 4, cached_input_tokens: 3 },
  })
  const invalid = JSON.stringify({
    type: 'item.started',
    item: { type: 'private-label', text: 'sensitive' },
  })
  for (const [stream, category, known] of [
    [invalid + '\n' + turn, 'unexpected-item', true],
    [invalid + '\n' + turn + '\n' + turn, 'unexpected-item', false],
    ['{"type":"error","message":"sensitive"}', 'provider-error', false],
    ['{"type":"turn.failed"}', 'turn-failed', false],
    [turn + '\n{"type":"model.rerouted"}', 'reroute', true],
    ['{"model":"sensitive"}\n' + turn, 'settings', true],
    ['{"type":"turn.completed"}', 'meter', false],
    [
      '{"type":"turn.completed","usage":{"input_tokens":9007199254740991,"output_tokens":2}}',
      'meter',
      false,
    ],
  ] as const) {
    const journal: object[] = []
    const r = createRun({
      problem: 'OeisA158110.a_0',
      budget: 6,
      minutes: 5,
      engine: 'proof',
      agents: 1,
      policy: 'single',
    })
    let calls = 0
    await assert.rejects(
      teamSearch(
        r,
        { arm: 'single', settings, definitions: '', tokenLimit: 1000 },
        {
          append: (e) => journal.push(e),
          propose: async () => ({
            response: JSON.stringify({ proof: 'skip', note: '' }),
            metadata: inferenceMetadata(++calls === 1 ? turn : stream, settings),
          }),
          prove: async () => assert.fail('Unexpected helper'),
          finish: async () => rejected,
        },
      ),
      { name: 'Error', message: /Unexpected model event|configuration changed|ambiguous usage/ },
    )
    assert.equal(calls, 2)
    assert.doesNotMatch(JSON.stringify(journal), /private-label|sensitive/)
    assert.deepEqual(
      journal.map((e) => (e as { type: string }).type),
      ['start', 'reserve', 'usage', 'proposal', 'trial', 'reserve', 'fault'],
    )
    assert.equal((journal.at(-1) as { tokens: number }).tokens, known ? 30 : 15)
    assert.partialDeepStrictEqual(journal.at(-1), {
      discarded: category,
      missingUsage: !known,
      meter: known ? { tokens: 15, cached: 3, output: 4 } : null,
    })
  }
})

test('standalone helpers and repairs identify one active proposition and only actual facts', () => {
  const r = createRun({
    problem: 'OeisA158110.a_0',
    budget: 6,
    minutes: 5,
    engine: 'proof',
    agents: 3,
    policy: 'adaptive',
  })
  const options = { arm: 'adaptive', settings, definitions: '', tokenLimit: 1000 } as const
  const history: Trial[] = [
    {
      key: 'plan',
      role: 'Planner',
      outcome: 'planned',
      branch: 0,
      score: 0,
      slot: 1,
      input: '',
      answer: '',
      tokens: 1,
      started: 0,
    },
  ]
  for (const role of ['Prover', 'Repairer']) {
    const d = decision(r, options, history, graph, [])
    assert.equal(d.role, role)
    const packet = JSON.parse(d.prompt.split('\n').at(-1)!)
    assert.equal(packet.statement, graph.steps[0].statement)
    assert.equal(packet.theorem, packet.statement)
    assert.equal(packet.key, 'h1')
    assert.equal(packet.target, undefined)
    assert.deepEqual(packet.facts, [])
    assert.ok(!d.prompt.includes(r.target.goal))
    assert.doesNotMatch(d.prompt, /by name helper/)
    assert.ok(decision(r, options, history, graph, [], 'legacy').prompt.includes('by name helper'))
    history.push({
      ...history[0],
      slot: d.slot,
      role: d.role,
      branch: d.branch,
      key: d.key,
      outcome: 'failed',
      proof: 'skip',
      log: 'unsolved goals',
    })
  }
  const next = decision(r, options, history, graph, [])
  assert.equal(next.key, 'goal')
  assert.equal(JSON.parse(next.prompt.split('\n').at(-1)!).statement, r.target.goal)
})
