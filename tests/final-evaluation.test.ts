import { identityQuery } from '../server/campaign/ladder-lean.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sha } from '../verifier/official/pins.ts'
import { model, formatSchema } from '../benchmarks/minif2f/threads.ts'
import { hash } from '../server/campaign/manifest.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { ladder, replayLedger, type IO, type Plan } from '../server/campaign/ladder.ts'
import { order } from '../server/campaign/comparison.ts'
import {
  panel,
  study,
  paired,
  summary,
  writerSeconds,
} from '../server/campaign/final-evaluation.ts'
const names = ['Nat.mul_comm']
const p: Plan = {
  study: study.key,
  feedback: 'counterexamples-v2',
  targets: panel.map(([id], i) => ({
    id,
    decl: id,
    goal: 'True ∧ ' + i + ' = ' + i,
    context: '',
    family: String(i),
    module: 'Module' + i,
    difficulty: 32,
  })),
  policy: 'fixed',
  controls: 'fixture',
  index: hash(names),
  excludedThreads: [sha('old')],
  environment: { model, cli: 'test', image: 'test', revision: 'test' },
}
async function trial(mode: string, plan = p) {
  const db = new BudgetLedger(':memory:')
  try {
    let n = 0
    const io: IO = {
      async write(session, prompt, reset, deadline) {
        if (mode === 'deadline') return { fault: 'deadline' }
        if (plan.study === 'final-completion-01' || plan.study === 'final-balance-01')
          assert(deadline && deadline > Date.now() + 900000)
        else assert.equal(deadline, undefined)
        if (mode === 'unknown') return { fault: 'provider' }
        const turn = String(++n)
        const first = session.startsWith(p.targets[0].id + '/')
        const win = mode === 'wins' && !first
        if (win) assert(reset)
        return {
          model,
          thread: mode === 'reuse' ? 'old' : session,
          turn,
          effort: 'xhigh',
          schema: hash(formatSchema('tactics')),
          proof: win ? 'trivial' : 'exact (bad' + turn + ')',
          ...(deadline
            ? {
                cumulative: {
                  inputTokens: 500,
                  cachedInputTokens: 100,
                  outputTokens: 500,
                  reasoningOutputTokens: mode === 'corrupt' ? 201 : 200,
                  totalTokens: 1000,
                },
              }
            : {}),
          usage: {
            inputTokens: 500,
            cachedInputTokens: 100,
            outputTokens: 500,
            reasoningOutputTokens: 200,
            totalTokens: 1000,
          },
        }
      },
      async check(q) {
        if (mode === 'unconfirmed')
          throw Error('Official checker failed. does not compile (exit 137: killed)')
        const ok = q.code.includes('  trivial')
        return {
          source: sha(q.code),
          worker: String(++n),
          ok,
          log: ok ? 'checked' : 'unsolved goals',
        }
      },
    }
    const result = await ladder(db, plan, io, names)
    assert.deepEqual(await replayLedger(db, plan.study, names), result)
    const rows = db.events(plan.study!)
    return { result, rows }
  } finally {
    db.close()
  }
}
test('final panel keeps the unsolved first family and offers all three arms to all fifteen', async () => {
  const { result, rows } = await trial('wins')
  assert.equal(result.status, 'complete')
  assert.deepEqual(
    result.runs.map((r) => r.run),
    p.targets.flatMap((t) => order(sha(t.goal)).map((a) => t.id + '/' + a)),
  )
  assert.deepEqual(
    result.runs.slice(0, 3).map((r) => r.solved),
    [false, false, false],
  )
  for (const e of rows)
    if (e.kind === 'reserve') {
      assert.deepEqual(e.request.caps, study.total)
      assert.deepEqual(e.request.runCaps, study.limits)
      assert(e.request.width <= 2)
    }
  const report = summary(result, rows, p.targets)
  assert.equal(report.complete, 15)
  assert.equal(report.primary.both, 14)
  assert.equal(report.primary.neither, 1)
  assert.equal(report.primary.difference, 0)
  assert.equal(report.primary.p, 1)
  assert.equal(report.arms.independent.calls, 34)
  assert.equal(report.arms.independent.failedTokens, 6000)
  assert.equal(report.arms.solo.tokensPerSolve, 20000 / 14)
  assert.equal(report.bands.under40.both, 14)
  assert.equal(report.bands.atLeast40.n, 0)
  assert.equal(report.bands.atLeast40.interval, null)
  assert.equal(report.common.parallel.missing, 14)
  assert.equal(report.six.primary.both, 14)
  assert.equal(report.shared.solved, 14)
  assert.equal(report.arms.cooperative.specialistCalls, 0)
})
test('panel rejects duplicate families, order drift, repeated threads and missing usage', async () => {
  await assert.rejects(
    trial('wins', { ...p, targets: p.targets.map((t) => ({ ...t, family: 'one' })) }),
  )
  await assert.rejects(trial('wins', { ...p, targets: p.targets.toReversed() }))
  for (const mode of ['reuse', 'unknown']) {
    const { result, rows } = await trial(mode)
    assert.equal(result.status, 'halted')
    assert.equal(result.calls, result.settled)
    assert.equal(rows.filter((e) => e.kind === 'reserve').length, 1)
    if (mode === 'unknown') assert.equal(result.tokens, null)
    const s = summary(result, rows, p.targets)
    assert.equal(s.complete, 0)
    assert.equal(s.primary.missing, 15)
    assert.deepEqual(s.primary.bounds, [-1, 1])
    assert.equal(s.primary.p, null)
  }
})
test('paired calculations use whole families and bound missing outcomes', () => {
  const x = paired([
    [true, false],
    [true, true],
    [false, null],
    [null, false],
  ])
  assert.equal(x.difference, null)
  assert.deepEqual(x.bounds, [0, 0.5])
  const s = paired(Array.from({ length: 15 }, (_, i) => [i < 6, false]))
  assert.equal(s.p, 0.03125)
  assert.equal(s.difference, 0.4)
  assert.equal(s.wins, 6)
  assert.equal(s.losses, 0)
  assert(paired([[true, true]]).interval![1] > 0)
})

test('polymorphic controls tie both sides to the same arbitrary universe', () => {
  const t = { ...p.targets[0], goal: '∀ (α : Type*), True' }
  const q = identityQuery(t, true)
  assert(q.code.includes('psIdentity.{u} : (∀ (α : Type u), True)'))
  assert(q.code.includes('@' + t.id + '.{u}'))
  assert(identityQuery(t).code.includes('Type*'))
  assert.throws(() => identityQuery({ ...t, goal: t.goal + ' ∧ ∀ (β : Type*), True' }, true))
})

test('fresh completion binds exactly the remaining eleven and preserves verification time and prior exposure', async () => {
  const plan: Plan = { ...p, study: 'final-completion-01', targets: p.targets.slice(4) }
  const { result, rows } = await trial('wins', plan)
  assert.equal(result.status, 'complete')
  assert.deepEqual(
    result.runs.map((r) => r.run),
    plan.targets.flatMap((t) => order(sha(t.goal)).map((a) => t.id + '/' + a)),
  )
  for (const r of rows)
    if (r.kind === 'reserve') {
      assert.deepEqual(r.request.runCaps, study.limits)
      assert.deepEqual(r.request.caps, { calls: 396, tokens: 12870000, seconds: 237600 })
      const seconds = Number(r.request.context.writerSeconds)
      assert(seconds > 900 && seconds <= 3600)
      assert.equal(r.request.minSeconds - seconds, r.request.width === 2 ? 3920 : 2100)
    }
  await assert.rejects(trial('wins', { ...plan, targets: p.targets }))
  await assert.rejects(trial('wins', { ...plan, targets: plan.targets.toReversed() }))
  const corrupt = await trial('corrupt', plan)
  assert.equal(corrupt.result.reason, 'unknown_usage')
  assert.equal(corrupt.result.tokens, null)
  const stopped = await trial('deadline', plan)
  assert.equal(stopped.result.reason, 'unknown_usage')
  assert.equal(stopped.result.tokens, null)
  const payments = stopped.rows.filter((e) => e.kind === 'settle')
  assert.equal(payments.length, 1)
  for (const c of payments[0].charges) assert.deepEqual(c.evidence?.answer, { fault: 'deadline' })
})

test('extra writer time shrinks with remaining time without borrowing from verification', () => {
  for (const need of [3000, 4820, 5200])
    for (const spare of [0, 5, 10.5, 575, 1500, 4000]) {
      const w = writerSeconds(need + spare, need)
      assert(w >= 900 && w <= 3600 && w <= 900 + spare)
    }
  assert.equal(writerSeconds(7200, 4820), 3275)
  assert.equal(writerSeconds(7200, 3000), 3600)
  assert.equal(writerSeconds(3005, 3000), 900)
})

test('only the twenty outstanding assignments can spend the balance, including the partial solo debit', async () => {
  const plan: Plan = { ...p, study: 'final-balance-01', targets: p.targets.slice(8) }
  await assert.rejects(trial('wins', { ...plan, targets: p.targets.slice(7) }))
  const { rows, result } = await trial('wins', plan)
  assert.equal(result.status, 'complete')
  assert.deepEqual(
    result.runs.map((r) => r.run),
    plan.targets.flatMap((t, i) =>
      order(sha(t.goal))
        .filter((a) => i !== 0 || a !== 'independent')
        .map((a) => t.id + '/' + a),
    ),
  )
  assert.equal(result.runs.length, 20)
  for (const e of rows)
    if (e.kind === 'reserve') {
      assert.deepEqual(e.request.caps, { calls: 239, tokens: 7755654, seconds: 143236 })
      assert.deepEqual(
        e.request.runCaps,
        e.request.run === plan.targets[0].id + '/solo'
          ? { calls: 11, tokens: 345654, seconds: 6436 }
          : study.limits,
      )
    }
  const bad = await trial('unconfirmed', plan)
  assert.equal(bad.result.reason, 'verifier_fault')
  assert.equal(bad.result.runs.length, 0)
})
