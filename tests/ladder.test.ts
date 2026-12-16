import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { model, formatSchema } from '../benchmarks/minif2f/threads.ts'
import { hash } from '../server/campaign/manifest.ts'
import { sha } from '../verifier/official/pins.ts'
import { assemble, splitPlan, type Target } from '../server/campaign/assembly.ts'
import {
  ladder,
  replayLedger,
  key,
  progress,
  type IO,
  type Plan,
} from '../server/campaign/ladder.ts'

const target: Target = {
  id: 'Unit.case_one',
  module: 'FormalConjectures.Test',
  goal: '2 + 2 = 4 ∧ 1 + 2 = 3',
  decl: 'Unit.case_one',
  context: '',
  family: 'a',
  difficulty: 31,
}
const facts = ['2 + 2 = 4', '1 + 2 = 3']
const proof = 'exact ⟨psFact1, psFact2⟩'
test('composition closes the exact official target with two checked, separately deletable declarations', () => {
  const split = splitPlan(target, proof, facts)
  assert(split)
  const a = assemble(target, split, ['rfl', 'rfl'])
  assert(a.code.includes('theorem OMA.solution : type_of% @Unit.case_one := by'))
  assert(a.code.includes(proof))
  assert.equal(a.without.length, 2)
  assert(!a.without[0].includes('theorem psFact1 ') && a.without[0].includes('theorem psFact2 '))
  assert.throws(() => assemble(target, split, ['rfl']))
  assert.throws(() => assemble(target, split, ['rfl', 'sorry']))
  assert.throws(() => assemble({ ...target, decl: 'Other' }, split, ['rfl', 'rfl']))
  for (const bad of [
    [facts[0]],
    [target.goal, facts[1]],
    ['psFact2', facts[1]],
    ['False', facts[1]],
    ['True\naxiom nope', facts[1]],
    [facts[0], facts[0]],
  ])
    assert.equal(splitPlan(target, proof, bad), null)
  assert(!splitPlan(target, 'exact psFact1', facts))
  assert(!splitPlan(target, 'exact Unit.case_one', []))
})
const plan: Plan = {
  targets: [
    target,
    { ...target, id: 'B.two', decl: 'B.two', family: 'b' },
    { ...target, id: 'C.three', decl: 'C.three', family: 'c' },
  ],
  environment: { cli: 'x', image: 'x', model, revision: 'x' },
  policy: 'fixture',
  controls: 'fixture',
}
function fixture(mode = 'ok') {
  let clock = 0,
    idx = 0,
    active = 0,
    peak = 0
  const db = new BudgetLedger(':memory:', () => clock)
  const prompts: string[] = []
  const io: IO = {
    async write(session, prompt) {
      assert.equal(db.events(key).at(-1)?.kind, 'reserve')
      prompts.push(prompt)
      const turn = String(++idx)
      peak = Math.max(peak, ++active)
      await new Promise((r) => setImmediate(r))
      clock += 10
      active--
      const role = session.split('/').at(-1)
      const opening = role === 'planner'
      const tokens = mode === 'overrun' ? 391000 : 1000
      return {
        turn,
        thread: mode === 'collision' ? 'same' : session,
        model,
        effort: 'xhigh',
        schema: hash(formatSchema('tactics')),
        proof: opening ? proof : mode === 'fail' ? 'exact bad' : 'rfl',
        ...(opening ? { facts } : {}),
        ...(mode === 'unknown' && role === 'left'
          ? {}
          : {
              usage: {
                inputTokens: tokens,
                cachedInputTokens: 100,
                outputTokens: 300,
                reasoningOutputTokens: 200,
                totalTokens: tokens + 300,
              },
            }),
      }
    },
    async check(q) {
      clock += 5
      const missing = ['psFact1', 'psFact2'].find(
        (s) =>
          q.code.includes(s) &&
          !q.code.includes('theorem ' + s + ' ') &&
          !q.code.includes('(' + s + ' :'),
      )
      const ok = !missing && !q.code.includes('  skip\n') && !q.code.includes('exact bad')
      return {
        source: sha(q.code),
        worker: String(++idx),
        ok,
        log: missing ? 'Unknown identifier `' + missing + '`' : ok ? 'passed' : 'unsolved goals',
        ...(q.kind === 'term' ? { used: mode !== 'unused' } : {}),
      }
    },
  }
  return { db, io, prompts, peak: () => peak }
}
test('three disjoint arms, no model assembly turn, shadow reconstruction and spent binding', async () => {
  const f = fixture()
  const result = await ladder(f.db, plan, f.io)
  assert.equal(result.status, 'complete')
  assert.equal(result.runs.length, 9)
  assert.equal(result.calls, 18)
  assert.equal(result.tokens, 18 * 1300)
  assert.equal(f.peak(), 2)
  assert.equal(result.runs.filter((x) => x.assembly).length, 3)
  assert.equal(result.runs.filter((x) => x.solved).length, 9)
  assert.deepEqual(await replayLedger(f.db), result)
  await assert.rejects(() => ladder(f.db, plan, f.io))
  f.db.close()
})
test('first-family futility and integrity stops cannot spend on another family', async () => {
  for (const mode of ['fail', 'overrun', 'unknown', 'collision', 'unused']) {
    const f = fixture(mode)
    const r = await ladder(f.db, plan, f.io)
    assert.equal(r.status, mode === 'fail' ? 'futility' : 'halted', mode)
    assert.equal(r.settled, r.calls)
    if (mode === 'unknown') assert.equal(r.tokens, null)
    if (mode === 'fail') assert.equal(r.runs.length, 3)
    assert(!f.prompts.some((p) => p.includes('B.two')))
    assert.deepEqual(progress(f.db), r)
    assert.deepEqual(await replayLedger(f.db), r)
    f.db.close()
  }
})

test('incorrect binder order and foreign facts cannot enter an accepted assembly', () => {
  const s = splitPlan(target, proof, facts)!
  assert.throws(() => assemble(target, s, ['exact psFact2', 'rfl']))
  assert.throws(() => assemble({ ...target, goal: '1=1' }, s, ['rfl', 'rfl']))
  assert(!splitPlan(target, proof, ['(1 = 1', facts[1]]))
  assert(!splitPlan(target, 'exact psFact1', [target.goal]))
})
test('an invalid split falls back to a full original and preserves the planner thread', async () => {
  const f = fixture()
  const writer = f.io.write
  f.io.write = async (session, prompt, reset) => {
    const a = await writer(session, prompt, reset)
    if (!session.endsWith('planner')) return a
    if (reset) return { ...a, facts: ['True'] }
    assert(!prompt.includes('Plan a useful reduction'))
    assert(prompt.includes('Prove the entire original'))
    return { ...a, proof: 'rfl', facts: undefined }
  }
  const r = await ladder(f.db, plan, f.io)
  assert.equal(r.status, 'complete')
  assert(
    r.runs
      .filter((x) => x.arm === 'cooperative')
      .every((x) => x.solved && x.calls === 2 && !x.assembly),
  )
  assert.deepEqual(await replayLedger(f.db), r)
  f.db.close()
})
test('checker faults stop dispatch and preserve every settled charge', async () => {
  const f = fixture()
  f.io.check = async () => {
    throw Error('offline worker')
  }
  const r = await ladder(f.db, plan, f.io)
  assert.equal(r.reason, 'verifier_fault')
  assert.equal(r.calls, r.settled)
  assert.equal(r.tokens, r.calls * 1300)
  assert.deepEqual(await replayLedger(f.db), r)
  f.db.close()
})
test('a repeated rejected proof remains charged but cannot trigger duplicate Lean work', async () => {
  const f = fixture('fail')
  const r = await ladder(f.db, { ...plan, feedback: 'diagnostic-v2' }, f.io)
  const rows = f.db.events(key)
  assert.equal(r.status, 'futility')
  assert.equal(r.calls, 18)
  assert(rows.some((x) => x.kind === 'decision' && x.detail.duplicate))
  assert(f.prompts.some((s) => s.includes('byte-for-byte')))
  assert.deepEqual(await replayLedger(f.db), r)
  f.db.close()
})
