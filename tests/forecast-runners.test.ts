import assert from 'node:assert/strict'
import test from 'node:test'
import { createRun, drive } from '../server/runner.ts'
import { teamSearch } from '../server/team.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { control, Guard } from '../server/forecast/guard.ts'

const mock = async () => ({ ok: false, log: 'unsolved goals' })
const config = {
  problem: 'PS105',
  policy: 'independent' as const,
  agents: 2,
  budget: 4,
  minutes: 3,
  engine: 'codex' as const,
}
test('T09/T11 dashboard drains the reserved wave and blocks missing usage on resume', async () => {
  const ledger = new BudgetLedger(':memory:')
  try {
    const r = createRun(config)
    r.control = control(r)
    const guard = new Guard(r, ledger)
    let calls = 0
    await drive(
      r,
      () => {},
      mock,
      async () => ({ tactic: 'simp', notes: 'fake', ...(++calls === 1 ? { tokens: 10 } : {}) }),
      guard,
    )
    assert.equal(calls, 2)
    assert.equal(r.status, 'Paused')
    assert.equal(r.reason, 'unknown_usage')
    r.status = 'Running'
    await drive(
      r,
      () => {},
      mock,
      async () => {
        calls++
        throw Error('forbidden')
      },
      new Guard(r, ledger),
    )
    assert.equal(calls, 2)
    assert.equal(ledger.events(r.control.campaign).filter((x) => x.kind === 'reserve').length, 1)
  } finally {
    ledger.close()
  }
})
test('T09/T10 guarded serial search preserves final check and charges one successful direct probe', async () => {
  const ledger = new BudgetLedger(':memory:')
  try {
    const run = createRun({
      ...config,
      problem: 'OeisA158110.a_0',
      engine: 'proof',
      policy: 'adaptive',
      agents: 3,
    })
    run.control = control(run, { mode: 'guarded', tokenLimit: 20000 })
    let calls = 0
    const result = await teamSearch(
      run,
      {
        arm: 'adaptive',
        settings: { model: 'fixture', effort: 'low' },
        tokenLimit: 20000,
        definitions: '',
      },
      {
        guard: new Guard(run, ledger),
        append: () => {},
        propose: async (prompt) => {
          calls++
          assert.doesNotMatch(prompt, /Propose a small acyclic graph/)
          return {
            response: JSON.stringify({ proof: 'skip', note: '' }),
            metadata: { tokens: 1234 },
          }
        },
        prove: async () => {
          throw Error('No helper budget')
        },
        finish: async () => ({
          ok: true,
          log: 'simulated',
          code: 'test',
          receipt: undefined,
          ablations: [],
        }),
      },
    )
    assert.equal(calls, 1)
    assert.equal(result.solved, true)
    assert.equal(result.tokens, 1234)
    assert.equal(ledger.events(run.control.campaign).filter((x) => x.kind === 'settle').length, 1)
  } finally {
    ledger.close()
  }
})

test('T14 a changed worker or model on resume cannot spend a second reservation', async () => {
  const db = new BudgetLedger(':memory:')
  try {
    const r = createRun({ ...config, agents: 1, policy: 'single' })
    r.control = control(r)
    let calls = 0
    await drive(
      r,
      () => {},
      async () => {
        throw Error('worker unavailable')
      },
      async () => {
        calls++
        return { tactic: 'simp', notes: 'fixture', tokens: 1300 }
      },
      new Guard(r, db),
    )
    assert.equal(r.status, 'Paused')
    assert.equal(r.attempts.length, 1)
    r.model = 'changed'
    r.status = 'Running'
    await drive(
      r,
      () => {},
      mock,
      async () => {
        calls++
        return { tactic: 'simp', notes: 'fixture', tokens: 10 }
      },
      new Guard(r, db),
    )
    assert.equal(calls, 1)
    assert.match(r.reason ?? '', /changed/)
    assert.equal(db.events(r.control.campaign).filter((e) => e.kind === 'reserve').length, 1)
  } finally {
    db.close()
  }
})

test('T14 preview defers before dispatch when only part of the wave fits', async () => {
  const { launchAssessment } = await import('../server/forecast/guard.ts')
  const r = createRun(config)
  const a = launchAssessment(r, control(r, { tokenLimit: 39999 }), true)
  assert.equal(a.status, 'defer')
  assert.deepEqual(a.reasons, ['insufficient_reserve'])
  assert.equal(launchAssessment(r, control(r, { tokenLimit: 40000 }), true).status, 'eligible')
  assert.equal(launchAssessment(r, control(r, { reserveSeconds: 181 }), true).status, 'defer')
  assert.equal(launchAssessment(r, control(r), false).status, 'blocked')
})

test('T06 record screening and forecast time separately from verification without changing deterministic inputs', () => {
  const db = new BudgetLedger(':memory:')
  try {
    const r = createRun(config)
    r.control = control(r)
    const guard = new Guard(r, db)
    guard.plan([], 2, false)
    const entry = db.events(r.control.campaign)[0]
    assert.ok(entry.kind === 'reserve')
    const timing = entry.request.context.timing as Record<string, number>
    assert.ok(timing.preflightMs >= 0 && timing.forecastMs >= 0 && timing.alternativesMs >= 0)
    assert.ok(timing.totalDecisionMs >= timing.forecastMs + timing.preflightMs)
    assert.equal('timing' in (entry.request.context.forecast as object), false)
  } finally {
    db.close()
  }
})
