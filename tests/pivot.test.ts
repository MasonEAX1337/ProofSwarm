import assert from 'node:assert/strict'
import { test } from 'node:test'
import { model, formatSchema } from '../benchmarks/minif2f/threads.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { ladder, replayLedger, type IO, type Plan } from '../server/campaign/ladder.ts'
import { hash } from '../server/campaign/manifest.ts'
import { direct, type Target } from '../server/campaign/assembly.ts'
import { sha } from '../verifier/official/pins.ts'
import { pivot, propose, observe, decide, changed } from '../server/campaign/pivot.ts'

const graph: Target = {
  id: 'Demo.caseOne',
  decl: 'Demo.caseOne',
  module: 'FormalConjectures.Demo',
  context: '',
  family: 'first',
  difficulty: 30,
  goal: '∀ x : ℕ, property x (x ^ 2 / 4) (x / 2)',
}
const color = {
  ...graph,
  id: 'Demo.caseTwo',
  decl: 'Demo.caseTwo',
  family: 'second',
  goal: '∀ f : ℕ → Fin 2, ∃ b : ℕ → ℕ, Good b ∧ ∃ j : Fin 2, ∀ U : Finset ℕ, U.Nonempty → f (sumFn b U) = j',
}
const a = 'have first : ∀ n : ℕ, n ≤ n + 1 := by\n  exact privateFailure\nexact close first'
const b = 'have renamed : ∀ m : ℕ, m ≤ m + 1 := by\n  exact anotherFailure\nexact close renamed'
const c = 'have other : ∀ S : Set ℕ, S ⊆ S := by\n  exact alternate\nexact finish other'
const log = (count: number, message = 'unsolved goals') =>
  'does not compile\n' +
  Array.from(
    { length: count },
    (_, i) => 'OMASubmission_1.lean:6:' + i + ': error: ' + message,
  ).join('\n')
function trial(proof: string, n = 1, message?: string) {
  return observe(graph, proof, {
    source: sha(direct(graph, proof)),
    ok: false,
    worker: 'w',
    log: log(n, message),
  })
}
test('stall follows the unresolved claim through local renames and tactic edits', () => {
  const first = trial(a),
    same = trial(b),
    other = trial(c)
  assert.equal(changed([first], same), false)
  assert.equal(changed([first], other), true)
  assert.equal(decide([first], false).action, 'repair')
  assert.equal(decide([first, same], false).action, 'switch')
  assert.equal(decide([first, same], true).action, 'stop')
  assert.equal(decide([trial(a, 3), trial(b, 2), trial(c, 1)], false).action, 'repair')
  assert.equal(decide([trial(a, 2), trial(b, 1), trial(c, 2)], false).action, 'switch')
  assert.throws(() =>
    observe(graph, a, { source: sha('unrelated'), ok: false, worker: 'w', log: log(1) }),
  )
})
test('timeouts and unavailable references are not mathematical evidence', () => {
  const timed = trial(a, 1, 'maximum number of heartbeats')
  assert.equal(timed.errors, null)
  assert.equal(decide([timed, timed], false).reason, 'resource')
  const api = trial(b, 1, 'Unknown identifier missing')
  assert.equal(decide([api, api], false).reason, 'reference')
})
test('generate typed alternatives from binders and operators only, refusing unsupported shapes', () => {
  const s = propose(graph)!
  assert.equal(s.facts.length, 2)
  assert(!s.facts.some((f) => f.includes('/')))
  assert(propose({ ...graph, goal: '∀ k : ℕ, P (k / 2) k' })?.proof)
  assert.equal(propose({ ...graph, goal: '∀ k : ℕ, P (k / 3) k' }), null)
  const cut = propose(color)!
  assert(cut.facts[0].includes('Set ℕ') && cut.facts[0].includes('sumFn b U'))
  assert(!cut.facts[0].includes('Fin 2'))
  assert.equal(propose({ ...color, goal: color.goal.replaceAll('Fin 2', 'Fin 3') }), null)
  assert.equal(propose({ ...color, goal: 'True' }), null)
})
const plan: Plan = {
  study: pivot.key,
  feedback: 'pivot-v1',
  excludedThreads: [sha('prior')],
  targets: [graph, color],
  structures: [propose(graph)!, propose(color)!],
  controls: 'tested',
  policy: 'fixed',
  environment: { model, image: 'fixture', revision: 'test', cli: 'cli' },
}
async function run(mode: string) {
  let now = 0
  const db = new BudgetLedger(':memory:', () => now)
  const jobs: { role: string; prompt: string; reset: boolean }[] = []
  let i = 0
  const io: IO = {
    async write(role, prompt, reset) {
      jobs.push({ role, prompt, reset })
      const n = jobs.length
      if (mode === 'time') now += 4000000
      const proof = role.startsWith(color.id)
        ? 'exact solved'
        : mode === 'invalid'
          ? 'classical'
          : mode === 'improving' && n === 3
            ? 'exact solved'
            : mode === 'echo'
              ? [a, b, a][n - 1]
              : [a, b, c, c, 'exact solved'][n - 1]
      const totalTokens = mode === 'over' ? 325001 : 18000
      return {
        proof,
        model,
        effort: 'xhigh',
        schema: hash(formatSchema('tactics')),
        turn: String(n),
        thread: mode === 'reuse' && n === 3 ? jobs[0].role : role,
        usage:
          mode === 'unknown'
            ? undefined
            : {
                inputTokens: totalTokens - 2000,
                outputTokens: 2000,
                totalTokens,
                cachedInputTokens: 9000,
                reasoningOutputTokens: 1200,
              },
      }
    },
    async check(q, fresh) {
      const ok =
        q.code.includes('exact solved') ||
        (q.code.includes('exact alternate') && mode === 'success')
      if (ok) assert(fresh)
      return {
        worker: String(++i),
        ok,
        source: sha(q.code),
        log: ok ? 'ok' : log(mode === 'improving' && jobs.length === 1 ? 3 : 1),
      }
    },
  }
  const result = await ladder(db, plan, io)
  assert.deepEqual(result, await replayLedger(db, pivot.key))
  await assert.rejects(ladder(db, plan, io), /already bound/)
  for (const e of db.events(pivot.key))
    if (e.kind === 'reserve') {
      assert.equal(e.request.width, 1)
      assert.equal(e.request.perCallTokens, 65000)
    }
  if (mode === 'echo') {
    const last = db
      .events(pivot.key)
      .filter((e) => e.kind === 'decision' && e.run.startsWith(graph.id) && e.detail.route)
      .at(-1)
    assert(last?.kind === 'decision')
    assert.deepEqual((last.detail.route as { decision: unknown }).decision, {
      action: 'stop',
      reason: 'duplicate',
    })
  }
  db.close()
  return { result, jobs }
}
test('one persistent writer, fresh structural restart on stall, independent target and exact replay', async () => {
  const { jobs, result } = await run('success')
  assert.equal(result.tokens, 72000)
  assert.deepEqual(
    jobs.map((x) => x.reset),
    [true, false, true, true],
  )
  assert(jobs[1].prompt.includes('unsolved goals'))
  assert(
    jobs[2].prompt.includes('property') &&
      jobs[2].prompt.includes('2 *') &&
      !jobs[2].prompt.includes('privateFailure'),
  )
  assert(!jobs[3].prompt.includes('property'))
  assert.deepEqual(
    result.runs.map((r) => r.solved),
    [true, true],
  )
  assert.equal(result.runs[0].pivot?.changed, true)
})
test('making progress earns repair, a second stall stops, format errors never trigger a restart', async () => {
  const better = await run('improving')
  assert(!better.jobs[2].reset)
  const stop = await run('stale')
  assert.equal(stop.result.runs[0].reason, 'alternative_stalled')
  assert.equal(stop.result.runs[0].calls, 4)
  assert(stop.result.runs[1].solved)
  const bad = await run('invalid')
  assert.equal(bad.result.runs[0].reason, 'invalid_submission')
  assert.equal(bad.result.runs[0].calls, 2)
})
test('time reserve, unknown usage, overspend and session reuse block further dispatch', async () => {
  for (const mode of ['unknown', 'over', 'reuse']) {
    const { result, jobs } = await run(mode)
    assert.equal(result.status, 'halted')
    assert.equal(jobs.length, mode === 'reuse' ? 3 : 1)
    if (mode === 'unknown') assert.equal(result.tokens, null)
  }
  const { result } = await run('time')
  assert.equal(result.runs[0].calls, 1)
})

test('technical churn cannot buy unlimited turns, improving submissions still get feedback', () => {
  const initial = trial(a, 4)
  const api = trial(b, 9, 'Unknown identifier missing')
  const timed = trial(c, 1, 'maximum number of heartbeats')
  assert.equal(decide([initial, api, timed], false).reason, 'mixed_stall')
  assert.equal(decide([initial, api, timed], true).action, 'stop')
  assert.equal(decide([initial, timed, trial(b, 2)], false).action, 'repair')
})
test('track a parameterized outer claim even when a nested error moves', () => {
  const withNested =
    'have step (k : ℕ) : k ≤ k + 1 := by\n  have side : True := by trivial\n  exact wrong\nexact finish'
  const v = observe(graph, withNested, {
    source: sha(direct(graph, withNested)),
    worker: 'w',
    ok: false,
    log: log(1).replace(':6:', ':7:'),
  })
  assert(v.outline.some((t) => t.includes('k ≤ k + 1')))
})

test('rehearsal binds both reductions, workers, blank and deletion controls to the exact statement', async () => {
  const { pivotControls, validatePivot } = await import('../benchmarks/campaign/pivot.ts')
  let k = 0
  const evidence = await pivotControls(plan.targets, async (q) => {
    const missing = ['psFact1', 'psFact2'].find(
      (s) =>
        q.code.includes(s) && !q.code.includes('(' + s + ' :') && !q.code.includes('theorem ' + s),
    )
    const ok = q.kind !== 'full' && !missing && !q.code.includes('  skip\n')
    return {
      source: sha(q.code),
      worker: String(++k),
      ok,
      log: ok ? 'ok' : missing ? 'Unknown identifier `' + missing + '`' : log(1),
      ...(q.kind === 'term' ? { used: true } : {}),
    }
  })
  assert.equal(k, 18)
  await validatePivot(plan.targets, evidence)
  for (const mutate of [
    (r: typeof evidence) => {
      r.path.reductions[0].results[2].ok = true
    },
    (r: typeof evidence) => {
      r.path.reductions[0].results.at(-1)!.used = false
    },
    (r: typeof evidence) => {
      r.checks[1].blank.worker = r.checks[0].identity.worker
    },
    (r: typeof evidence) => {
      r.checks[0].simple.source = sha('modified')
    },
    (r: typeof evidence) => {
      r.path.reductions[1].split.proof = 'exact fake'
    },
  ]) {
    const edited = structuredClone(evidence)
    mutate(edited)
    await assert.rejects(validatePivot(plan.targets, edited))
  }
})

test('a restart that copies the earlier script stops with a matching ledger reason', async () => {
  const { result } = await run('echo')
  assert.equal(result.runs[0].calls, 3)
  assert.equal(result.runs[0].pivot?.changed, false)
})
