import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRun, drive, recover } from '../server/runner.ts'
import { audited, decodeActions, usage, verify, version } from '../server/adapters.ts'
import { allocate, plan, visible, source } from '../server/search.ts'
import { summary, type Config, type Run, type Attempt } from '../shared.ts'
import { witnessMenu, certificate } from '../server/witness.ts'

const config: Config = {
  problem: 'PS104',
  agents: 3,
  budget: 7,
  engine: 'local',
  minutes: 1,
  policy: 'adaptive',
}
const reject = async () => ({ ok: false, log: 'unsolved' })
const attempt: Attempt = {
  branch: 0,
  state: 'verified',
  index: 1,
  started: 0,
  tactic: 'simp',
  stage: 'lemma',
}

test('UCB rewards a verified branch and explores others', () => {
  const r = createRun(config)
  assert.deepEqual(allocate(r, 3), [0, 1, 2])
  r.attempts = [
    { ...attempt, state: 'pruned' },
    { ...attempt, branch: 1 },
    { ...attempt, branch: 2, state: 'pruned' },
  ]
  assert.deepEqual(allocate(r, 3), [1, 0, 2])
  assert.equal(plan(r, 2).sharedFrom, 1)
  r.policy = 'independent'
  assert.deepEqual(allocate(r, 3), [0, 1, 2])
  assert.equal(plan(r, 2).sharedFrom, undefined)
  assert.equal(visible(r, 2).length, 1)
})
test('batch reservation is bounded, even if every worker fails to prove the goal', async () => {
  for (const policy of ['single', 'independent', 'adaptive'] as const) {
    const r = createRun({ ...config, policy })
    let max = 0
    await drive(
      r,
      (r) => {
        max = Math.max(max, summary([r]).active)
      },
      reject,
    )
    assert.equal(r.status, 'Exhausted')
    assert.equal(r.attempts.length, 7)
    assert.equal(max, r.agents)
  }
})
test('a helper alone is not a solution', async () => {
  const r = createRun({ ...config, budget: 1 })
  await drive(
    r,
    () => {},
    async () => ({ ok: true, log: 'checked helper' }),
  )
  assert.equal(r.status, 'Exhausted')
  assert.equal(r.attempts[0].state, 'verified')
  assert.equal(summary([r]).verified, 0)
})
test('provider limits suspend scheduling, then resume within the original cap', async () => {
  const r = createRun({ ...config, engine: 'codex' })
  const save = () => {}
  await drive(r, save, reject, async () => {
    throw Error('Usage limit')
  })
  assert.equal(r.status, 'Paused')
  assert.equal(r.attempts.length, 3)
  assert.equal(r.reason, 'Usage limit')
  r.status = 'Running'
  await drive(r, save, reject, async () => ({ tactic: 'simp', notes: 'test' }))
  assert.equal(r.attempts.length, 7)
  assert.equal(r.status, 'Exhausted')
  assert.ok(summary([r]).missingUsage)
})
test('recovery never replays reserved calls or charges downtime', () => {
  const r = createRun(config)
  r.since = 100
  r.attempts = [{ ...attempt, state: 'active' }]
  recover(r, 350)
  assert.equal(r.elapsed, 250)
  assert.equal(r.attempts[0].state, 'error')
  assert.equal(r.status, 'Paused')
  assert.equal(r.since, undefined)
})
test('reject unknown axioms, missing audits, malformed actions and untrusted code', () => {
  assert.ok(audited("'candidate' depends on axioms: [propext,\n Quot.sound]", 'candidate'))
  assert.ok(!audited("'candidate' depends on axioms: [sorryAx]", 'candidate'))
  assert.ok(!audited("'helper' does not depend on any axioms", 'candidate'))
  for (const actions of [[], [100], [-1], ['sorry'], ['#eval 1'], [1, 2, 3, 4, 5]])
    assert.throws(() => decodeActions(JSON.stringify({ actions, note: '' })))
  assert.equal(decodeActions('{"actions":[1,2],"note":"ok"}').tactic, 'simp\n  omega')
  assert.throws(() => certificate('not a menu item'))
  assert.throws(() => decodeActions('{"actions":[1,2],"note":"ok"}', witnessMenu))
})
test('usage includes cached input once and unknown remains unknown', () => {
  assert.deepEqual(usage('other event'), {})
  assert.deepEqual(
    usage(
      '{"type":"turn.completed","usage":{"input_tokens":42,"cached_input_tokens":12,"output_tokens":8}}',
    ),
    { tokens: 50, cached: 12, output: 8 },
  )
})
test('local deterministic benchmark reproduces the recorded search decisions', async () => {
  const traces: Run[] = JSON.parse(readFileSync('benchmarks/local.json', 'utf8')).runs
  for (const trace of traces) {
    const r = createRun({
      ...config,
      problem: trace.problem,
      policy: trace.policy,
      budget: trace.budget,
    })
    let i = 0
    const seen: string[] = []
    await drive(
      r,
      () => {},
      async (code) => {
        seen.push(code)
        return { ok: trace.attempts[i++]?.state === 'verified', log: '' }
      },
    )
    assert.deepEqual(
      seen,
      trace.attempts.map((a) => a.code),
    )
    assert.equal(r.status, trace.status)
  }
})
test('Lean verifies replay and each recorded goal, and rejects holes and bad certificates', async (t) => {
  if (!(await version())) {
    t.skip('Lean 4.19.0 not installed')
    return
  }
  assert.equal(
    (await verify('theorem candidate : False := by sorry\n#print axioms candidate')).ok,
    false,
  )
  const replay = createRun({ ...config, problem: 'A119591.H1' })
  const valid = source(replay, { ...attempt, stage: 'goal' }, witnessMenu[3])
  assert.equal(valid, readFileSync('lean/Replay.lean', 'utf8'))
  assert.ok((await verify(valid)).ok)
  assert.ok(!(await verify(valid.replace('trial 278', 'trial 2'))).ok)
  const traces: Run[] = JSON.parse(readFileSync('benchmarks/local.json', 'utf8')).runs
  const proofs = new Set(
    traces.flatMap((r) =>
      r.attempts.filter((a) => a.stage === 'goal' && a.state === 'verified').map((a) => a.code!),
    ),
  )
  for (const code of proofs) assert.ok((await verify(code)).ok)
})
