import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { formatSchema, model } from '../benchmarks/minif2f/threads.ts'
import { hash } from '../server/campaign/manifest.ts'
import { sha } from '../verifier/official/pins.ts'
import {
  progress,
  auditTrial,
  compare,
  limits,
  key,
  order,
  type TrialIO,
  type TrialPlan,
} from '../server/campaign/comparison.ts'

const proposition = '∀ (n : ℕ), n + 1 ≠ 0'
const plan: TrialPlan = {
  target: {
    id: 'putnam_1900_a5',
    split: 'Valid',
    tier: 'advanced',
    stratum: 'putnam',
    family: 'fixture',
    opens: [],
    statement: '(n : ℕ) : n + 1 ≠ 0',
    proposition,
    statementHash: sha(proposition),
    line: 1,
    sourceHash: 's',
    shape: 's',
    induction: null,
  },
  history: 'test',
  environment: { revision: 'x', model, image: 'x', cli: 'x' },
  policy: 'policy',
  caps: limits,
  controls: 'tested',
}
function fixture(mode = 'success') {
  let time = 0,
    worker = 0,
    active = 0,
    peak = 0
  const db = new BudgetLedger(':memory:', () => time)
  const prompts: { role: string; prompt: string; reset: boolean }[] = []
  const fresh = () => 'w' + ++worker
  const io: TrialIO = {
    async write(role, prompt, reset) {
      assert.equal(db.events(key).at(-1)?.kind, 'reserve')
      const index = prompts.length
      const n = prompts.filter((x) => x.role === role).length
      prompts.push({ role, prompt, reset })
      peak = Math.max(peak, ++active)
      await new Promise((r) => setImmediate(r))
      active--
      time += mode === 'time' ? 4500000 : 100
      const planned = role === 'opening' && mode !== 'solved'
      const proof = planned
        ? 'exact Nat.ne_of_gt psBridge'
        : role === 'opening'
          ? 'exact Nat.succ_ne_zero n'
          : mode === 'reject' || (mode === 'full' && (role === 'solo' ? n < 3 : n < 1))
            ? 'exact bad' + role + n
            : role === 'helper'
              ? 'exact Nat.succ_pos n'
              : role === 'consumer'
                ? 'exact Nat.ne_of_gt (psCheckedFact n)'
                : 'exact Nat.succ_ne_zero n'
      const inputTokens = mode === 'overrun' ? 325000 : 10000
      const unknown =
        (mode === 'meter' && role === 'opening') ||
        (mode === 'parallel-meter' && role === 'independent1')
      return {
        thread: mode === 'collision' ? 't' : role === 'opening' ? 'solo' : role,
        turn: String(index),
        model,
        effort: 'xhigh',
        schema: hash(formatSchema('tactics')),
        proof,
        queries: [],
        ...(planned ? { proposal: '0 < n + 1' } : {}),
        ...(unknown
          ? {}
          : {
              usage: {
                inputTokens,
                cachedInputTokens: 50,
                outputTokens: 2000,
                reasoningOutputTokens: 1000,
                totalTokens: inputTokens + 2000,
              },
            }),
      }
    },
    async check(code) {
      time += 10
      const bad = code.includes('exact bad')
      const missing = code.includes('psBridge') && !code.includes('(psBridge :')
      const blank = code.includes('  skip\n')
      const ok = !blank && !bad && !missing && !(mode === 'nosplit' && code.includes('psBridge'))
      return {
        source: sha(code),
        ok,
        log: blank ? 'unsolved goals' : ok ? 'valid' : 'failed',
        worker: fresh(),
        errors: ok ? 0 : 1,
        diagnostic: ok ? '' : missing ? 'Unknown identifier `psBridge`' : 'failed',
      }
    },
    async diagnose() {
      return { progress: null, signatures: [] }
    },
    async locate() {
      throw Error('unexpected')
    },
    async review(x) {
      const checks = x.checked.map((v) => ({ ...v.check, worker: fresh() }))
      if (!x.winner) return { checks }
      const blank = {
        ok: false,
        source: sha(x.blank!),
        log: 'unsolved goals',
        errors: 1,
        worker: fresh(),
      }
      return {
        checks,
        blank,
        upstream: { source: sha(x.upstream!), worker: fresh(), audit: 'clean' },
        ...(x.without
          ? {
              term: { used: mode !== 'unused', worker: fresh(), source: sha(x.winner) },
              deletion: {
                ...blank,
                worker: fresh(),
                source: sha(x.without),
                diagnostic: 'Unknown identifier `psCheckedFact`',
              },
            }
          : {}),
      }
    },
    original(_t, proof, helper) {
      return 'upstream ' + (helper ?? '') + proof
    },
  }
  return { db, io, prompts, run: () => compare(db, plan, io), peak: () => peak }
}
test('One shared opening, four persistent solo turns, parallel private histories and checked handoff under identical budgets', async () => {
  const f = fixture('full')
  const r = await f.run()
  assert.equal(r.status, 'complete')
  assert.equal(r.calls, 13)
  assert.equal(r.tokens, 156000)
  const report = progress(f.db)
  assert('opening' in report)
  assert.equal(report.opening.calls, 1)
  assert.equal(report.reasoning, 13000)
  assert.equal(report.cached, 650)
  assert(report.overlapMs > 0)
  assert.equal(report.arms.length, 3)
  assert.equal(f.peak(), 2)
  assert.deepEqual(
    r.arms.map((x) => x.arm),
    order(plan.target.statementHash),
  )
  for (const a of r.arms) {
    assert.equal(a.calls, 5)
    assert.equal(a.tokens, 60000)
    assert.equal(a.solved, true)
    assert.equal(a.cooperation, a.arm === 'cooperative')
  }
  assert.deepEqual(
    f.prompts.filter((x) => x.role === 'solo').map((x) => x.reset),
    [false, false, false, false],
  )
  assert(f.prompts.slice(1).every((x) => x.prompt.includes('0 < n + 1')))
  assert(
    f.prompts
      .filter((x) => x.role === 'independent1')
      .every((x) => !x.prompt.includes('badindependent2')),
  )
  assert(!f.prompts.find((x) => x.role === 'consumer')!.prompt.includes('exact Nat.succ_pos n'))
  assert(f.prompts.find((x) => x.role === 'consumer')!.prompt.includes('psCheckedFact'))
  assert.deepEqual(await auditTrial(f.db, f.io.original), r)
  await assert.rejects(f.run())
  f.db.close()
})
test('A solved opening, failed split, drift, clock or metering faults cannot trigger a replacement', async () => {
  for (const [mode, status] of Object.entries({
    solved: 'opening_solved',
    nosplit: 'no_split',
    meter: 'usage_unknown',
    overrun: 'overrun',
    time: 'insufficient_reserve',
    collision: 'invalid_run',
    'parallel-meter': 'usage_unknown',
  })) {
    const f = fixture(mode),
      r = await f.run()
    assert.equal(r.status, status, mode)
    if (mode.includes('meter')) assert.equal(r.tokens, null)
    if (mode === 'parallel-meter')
      assert.equal(f.prompts.filter((x) => x.role.startsWith('independent')).length, 2)
    if (!['parallel-meter', 'collision'].includes(mode)) assert.equal(r.calls, 1)
    assert.deepEqual(await auditTrial(f.db, f.io.original), r)
    f.db.close()
  }
})
test('All failed arms remain in the denominator, unused shared facts cannot earn cooperation', async () => {
  for (const mode of ['reject', 'unused']) {
    const f = fixture(mode),
      r = await f.run()
    assert.equal(r.status, 'complete')
    assert.equal(r.arms.length, 3)
    assert(r.arms.every((a) => a.solved === (mode === 'unused') && !a.cooperation))
    assert.equal(r.calls, mode === 'reject' ? 11 : 6)
    assert.deepEqual(await auditTrial(f.db, f.io.original), r)
    f.db.close()
  }
})
test('Replayed charge ordering, unsettled waves and independent workers are mandatory', async () => {
  const f = fixture()
  const review = f.io.review
  f.io.review = async (x) => {
    const r = await review(x)
    r.checks[0].worker = x.checked[0].check.worker
    return r
  }
  const r = await f.run()
  assert.equal(r.status, 'replay_failed')
  assert.deepEqual(await auditTrial(f.db, f.io.original), r)
  f.db.close()
})

test('A checked opening rejection can supply the shared reduction without a planner note', async () => {
  const f = fixture(),
    { write, check } = f.io
  f.io.write = async (...args) => {
    const a = await write(...args)
    if (args[0] === 'opening') {
      delete a.proposal
      a.proof = 'have psBridge : 0 < n + 1 := by\n  exact bad\nexact Nat.ne_of_gt psBridge'
    }
    return a
  }
  f.io.check = async (code) => {
    const v = await check(code)
    if (code.includes('psCondition'))
      return { ...v, ok: true, errors: 0, log: 'valid', diagnostic: '' }
    return v
  }
  f.io.locate = async (_t, _p, v) => ({
    ...v,
    worker: 'observed',
    sites: [{ line: 1, last: 1, column: 8 }],
  })
  const r = await f.run()
  assert.equal(r.status, 'complete')
  assert.equal(r.calls, 6)
  for (const a of r.arms) assert(a.firstVerifiedMs !== null && a.firstVerifiedMs <= a.elapsedMs)
  const s = progress(f.db)
  assert('matched' in s)
  assert.equal(s.matched?.calls, 2)
  assert.deepEqual(s.matched?.solved, { solo: true, cooperative: false, independent: false })
  assert.deepEqual(await auditTrial(f.db, f.io.original), r)
  f.db.close()
})
test('Interruption preserves an unknown outstanding charge and blocks live restart', async () => {
  const f = fixture()
  function gate() {
    let resolve!: () => void
    const promise = new Promise<void>((r) => (resolve = r))
    return { promise, resolve }
  }
  const entered = gate(),
    resume = gate()
  f.io.write = async () => {
    entered.resolve()
    await resume.promise
    return { fault: 'interrupted' }
  }
  const running = f.run()
  await entered.promise
  try {
    const status = progress(f.db)
    assert('tokens' in status && status.tokens === null && status.settled === 0)
    await assert.rejects(f.run())
  } finally {
    resume.resolve()
  }
  const r = await running
  assert.equal(r.status, 'usage_unknown')
  assert.equal(r.calls, 1)
  await assert.rejects(f.run())
  f.db.close()
})
