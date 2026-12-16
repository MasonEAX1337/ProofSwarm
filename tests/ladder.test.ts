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
function fixture(mode = 'ok', campaign: string = key) {
  let clock = 0,
    idx = 0,
    active = 0,
    peak = 0
  const db = new BudgetLedger(':memory:', () => clock)
  const prompts: string[] = []
  const io: IO = {
    async write(session, prompt) {
      assert.equal(db.events(campaign).at(-1)?.kind, 'reserve')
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

const ramseyTarget: Target = {
  ...target,
  family: sha('ramsey'),
  id: 'RamseyNumbers.ramsey_number_three_three',
  decl: 'RamseyNumbers.ramsey_number_three_three',
  module: 'FormalConjectures.Wikipedia.RamseyNumbers',
  goal: 'SimpleGraph.classicalRamsey 3 3 = 6',
  difficulty: 42,
}
const single = {
  ...plan,
  study: 'ramsey-01' as const,
  feedback: 'diagnostic-v2' as const,
  targets: [ramseyTarget],
}
test('Ramsey gets one fresh binding with exactly three equal arms and no renewal', async () => {
  for (const mode of ['fail', 'ok', 'unknown', 'overrun']) {
    const f = fixture(mode, single.study)
    const r = await ladder(f.db, single, f.io)
    assert.equal(r.key, single.study)
    assert(!f.db.events(key).length)
    const rows = f.db.events(single.study)
    for (const e of rows)
      if (e.kind === 'reserve') {
        assert.deepEqual(e.request.caps, { calls: 18, tokens: 1170000, seconds: 21600 })
        assert.deepEqual(e.request.runCaps, { calls: 6, tokens: 390000, seconds: 7200 })
        assert.equal(e.request.perCallTokens, 65000)
      }
    if (mode === 'fail') {
      assert.equal(r.calls, 18)
      assert.deepEqual(
        r.runs.map((x) => [x.arm, x.calls]),
        [
          ['independent', 6],
          ['solo', 6],
          ['cooperative', 6],
        ],
      )
      assert.equal(r.status, 'futility')
    } else if (mode === 'ok') {
      assert.equal(r.calls, 6)
      assert.equal(r.runs.length, 3)
      assert(r.runs.every((x) => x.solved))
    } else {
      assert.equal(r.calls, 2)
      assert.equal(r.status, 'halted')
    }
    assert.equal(r.calls, r.settled)
    assert.deepEqual(await replayLedger(f.db, single.study), r)
    await assert.rejects(() => ladder(f.db, single, f.io), /already bound/)
    f.db.close()
  }
})
test('Ramsey does not accept a substituted goal, a second family or historical feedback', async () => {
  const f = fixture('fail', single.study)
  for (const p of [
    { ...single, targets: [target] },
    { ...single, targets: [{ ...ramseyTarget, goal: 'True' }] },
    { ...single, targets: [ramseyTarget, target] },
    { ...single, feedback: undefined },
  ]) {
    await assert.rejects(() => ladder(f.db, p, f.io))
    assert(!f.db.events(single.study).length)
  }
  f.db.close()
})
test('only the first selection record of an authenticated, unoffered prior target is exempt', async () => {
  const { unoffered } = await import('../server/campaign/ladder-targets.ts')
  const f = fixture()
  const prior = { ...plan, targets: [target, ramseyTarget, plan.targets[2]] }
  const genesis = f.db.record(key, 'block', { plan: prior, scope: hash(prior) })
  const receipt = { manifest: hash(prior), ledger: f.db.record(key, 'closed', { stop: 'halted' }) }
  assert.equal(unoffered(f.db.events(key), receipt, ramseyTarget), genesis)
  assert.throws(() => unoffered(f.db.events(key), { ...receipt, ledger: 'wrong' }, ramseyTarget))
  assert.throws(() => unoffered(f.db.events(key), receipt, { ...ramseyTarget, context: 'altered' }))
  f.db.record(key, ramseyTarget.id + '/solo', { begin: ramseyTarget.id + '/solo' })
  receipt.ledger = f.db.record(key, 'closed', { stop: 'halted' })
  assert.throws(() => unoffered(f.db.events(key), receipt, ramseyTarget))
  f.db.close()
})

test('offline extension uses real wave reservations and stops after a seventh-turn proof', async () => {
  const { simulateExtensions } = await import('../server/campaign/ladder.ts')
  const f = fixture('fail', single.study)
  const write = f.io.write,
    check = f.io.check
  let n = 0
  f.io.write = async (session, prompt, reset) => {
    const a = await write(session, prompt, reset)
    if (!session.endsWith('/solo')) return a
    n++
    return { ...a, proof: n === 7 ? 'rfl' : 'exact bad' + n }
  }
  f.io.check = async (q, fresh) => {
    const v = await check(q, fresh)
    if (!v.ok && /exact bad\d/.test(q.code))
      v.log = 'does not compile\n' + 'OMASubmission_7.lean:7:1: error: bad\n'.repeat(8 - n)
    return v
  }
  const r = await simulateExtensions(f.db, single, f.io)
  const solo = r.runs.find((a) => a.arm === 'solo')!
  assert.equal(r.simulation, true)
  assert.equal(solo.calls, 7)
  assert.equal(solo.solved, true)
  assert.equal(r.settled, r.calls)
  assert.equal(r.runs.find((a) => a.arm === 'independent')?.calls, 6)
  assert.equal(r.calls, 19)
  const reservations = f.db
    .events(single.study)
    .filter((e) => e.kind === 'reserve' && e.request.at >= 6)
  assert.equal(reservations.length, 1)
  const [e] = reservations
  assert(
    e.kind === 'reserve' &&
      e.request.width === 1 &&
      e.request.perCallTokens === 65000 &&
      e.request.runCaps.tokens === 390000,
  )
  assert.deepEqual(await replayLedger(f.db, single.study), r)
  f.db.close()
})

test('a live database cannot be used to simulate extensions', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { simulateExtensions } = await import('../server/campaign/ladder.ts')
  const path = mkdtempSync(join(tmpdir(), 'allocation-test-')),
    f = fixture()
  const file = new BudgetLedger(join(path, 'protected.db'))
  try {
    await assert.rejects(() => simulateExtensions(file, single, f.io), /in-memory/)
    assert.equal(file.events(single.study).length, 0)
    assert.equal(f.prompts.length, 0)
  } finally {
    file.close()
    f.db.close()
    rmSync(path, { recursive: true, force: true })
  }
})

test('a narrowing wave reserves just the improving private writer and charges an unknown outcome', async () => {
  const { simulateExtensions } = await import('../server/campaign/ladder.ts')
  const f = fixture('fail', single.study),
    write = f.io.write,
    check = f.io.check
  let turns = 0
  f.io.write = async (session, prompt, reset) => {
    const a = await write(session, prompt, reset)
    if (!session.includes('/independent/')) return a
    turns++
    if (turns === 7) return { ...a, usage: undefined }
    return { ...a, proof: 'exact bad' + turns }
  }
  f.io.check = async (q, fresh) => {
    const v = await check(q, fresh)
    const n = q.code.match(/exact bad(\d)/)?.[1]
    if (n)
      v.log =
        'does not compile\n' +
        'OMASubmission_3.lean:9:1: error: failed\n'.repeat([0, 4, 4, 4, 3, 4, 2][+n])
    return v
  }
  const r = await simulateExtensions(f.db, single, f.io)
  const last = f.db.events(single.study).findLast((e) => e.kind === 'reserve')
  assert(last?.kind === 'reserve' && last.request.width === 1 && last.request.at === 6)
  const jobs = last.request.context.jobs as { session: string; reset: boolean }[]
  assert(jobs[0].session.endsWith('/right') && !jobs[0].reset)
  assert.equal(r.calls, 7)
  assert.equal(r.unknown, 1)
  assert.equal(r.tokens, null)
  assert.equal(r.status, 'halted')
  assert.deepEqual(await replayLedger(f.db, single.study), r)
  f.db.close()
})

test('the isolated 358 grant spends extensions only after the six-call checkpoint', async () => {
  const { erdos } = await import('../server/campaign/erdos358.ts')
  const p: Plan = {
    ...plan,
    study: erdos.key,
    feedback: 'diagnostic-v3',
    targets: [{ ...target, id: erdos.id, decl: erdos.id, goal: erdos.goal, module: erdos.module }],
  }
  const f = fixture('fail', erdos.key)
  const write = f.io.write,
    check = f.io.check
  let n = 0
  f.io.write = async (session, prompt, reset) => {
    const a = await write(session, prompt, reset)
    if (session.endsWith('/solo')) {
      n++
      if (n === 1)
        return { ...a, proof: undefined, issue: 'command', restriction: 'scope', line: 12 }
      return { ...a, proof: n === 7 ? 'rfl' : 'exact bad' + n }
    }
    return a
  }
  f.io.check = async (q, fresh) => {
    const v = await check(q, fresh)
    if (!v.ok && /exact bad\d/.test(q.code))
      v.log = 'does not compile\n' + 'OMASubmission_42.lean:4:1: error: failure\n'.repeat(8 - n)
    return v
  }
  await assert.rejects(() => ladder(f.db, { ...p, targets: single.targets }, f.io))
  await assert.rejects(() => ladder(f.db, { ...p, feedback: 'diagnostic-v2' }, f.io))
  const r = await ladder(f.db, p, f.io)
  assert(!r.simulation)
  assert.equal(r.status, 'complete')
  assert.deepEqual(
    r.runs.map((x) => [x.arm, x.calls, x.solved]),
    [
      ['independent', 6, false],
      ['cooperative', 6, false],
      ['solo', 7, true],
    ],
  )
  assert(f.prompts.every((s) => s.includes('set_option')))
  assert(f.prompts.some((s) => s.includes('line 12') && s.includes('fully qualified')))
  const e = f.db.events(erdos.key)
  const { compareCheckpoint } = await import('../server/campaign/call-allocation.ts')
  const paired = compareCheckpoint(e)
  const row = paired.at(-1)!
  assert.equal(row.six.solved, false)
  assert.equal(row.six.tokens, 6 * 1300)
  assert.equal(row.final.solved, true)
  assert.equal(row.extraTokens, 1300)
  assert.equal(row.extraCalls, 1)
  assert.equal(paired[0].extraCalls, 0)
  assert.equal(paired[0].final.solved, false)
  for (const v of e)
    if (v.kind === 'reserve') {
      assert.deepEqual(v.request.caps, { calls: 36, tokens: 1170000, seconds: 21600 })
      assert.deepEqual(v.request.runCaps, { calls: 12, tokens: 390000, seconds: 7200 })
      if (v.request.run.endsWith('independent')) assert.equal(v.request.minSeconds, 4060)
      if (v.request.at >= 6) assert(v.request.run.endsWith('solo') && v.request.at === 6)
    }
  assert.equal(f.db.events(key).length + f.db.events(single.study).length, 0)
  await assert.rejects(() => ladder(f.db, p, f.io), /already bound/)
  assert.deepEqual(await replayLedger(f.db, erdos.key), r)
  f.db.close()
})
