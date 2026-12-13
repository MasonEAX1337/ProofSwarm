import assert from 'node:assert/strict'
import { test } from 'node:test'
import { run, audit, type IO } from '../benchmarks/minif2f/matched.ts'
import { config } from '../benchmarks/minif2f/comparison.ts'
import { extract } from '../benchmarks/minif2f/panel.ts'
import { candidate, inspect } from '../benchmarks/minif2f/verify.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import lock from '../benchmarks/minif2f/panel.lock.json' with { type: 'json' }
const tasks = ['amc', 'induction'].map(
  (k, i) =>
    extract('theorem ' + k + '_fixture (n : ℕ) : n + ' + i + ' ≥ n := by\n  sorry', 'Valid')
      .rows[0],
)
const stub: IO = {
  before: () => {},
  generate: async (text) => ({
    response: JSON.stringify({
      proof: text.includes('PSFamily') || text.includes('previousProof') ? 'omega' : 'skip',
      note: '',
    }),
    metadata: { tokens: 7 },
  }),
  check: async (task, sub) => {
    const code = candidate(task, sub)
    const ok = !code.includes('skip')
    const data = ok ? "'candidate' does not depend on any axioms" : 'unsolved goals'
    const out = JSON.stringify({
      fileName: 'Helper.lean',
      pos: { line: code.trimEnd().split('\n').length, column: 0 },
      severity: ok ? 'information' : 'error',
      data,
    })
    return {
      ...inspect(code, 'candidate', { code: ok ? 0 : 1, out }),
      solved: ok && ['direct', 'combine'].includes(sub.kind),
      stage: sub.kind,
      target: task.statementHash,
      panel: lock.digest,
    }
  },
}
test('paired ledger replays exact prompts, helper receipts, combined proofs, deletion checks and both policy costs', async (t) => {
  let now = 0
  const db = new BudgetLedger(':memory:', () => ++now)
  t.after(() => db.close())
  const r = await run(tasks, db, 'seal', stub)
  const checked = await audit(tasks, db, 'seal')
  assert.deepEqual(r.stats, checked.stats)
  assert.equal(checked.stats.staged.solved, 1)
  assert.equal(checked.stats.handoffOnly, 2)
  assert.equal(checked.stats.physical.tokens, 56)
  assert.equal(checked.stats.retry.tokens, 28)
  assert.equal(checked.stats.handoff.tokens, 28)
  await assert.rejects(audit(tasks, db, 'changed'))
  await assert.rejects(audit([...tasks].reverse(), db, 'seal'))
  await assert.rejects(run(tasks, db, 'seal', stub), /already started/)
})
test('unknown usage, overshoot, replay mismatch and infrastructure faults stop without a second reservation', async () => {
  for (const cause of ['meter', 'excess', 'replay', 'worker', 'timeout']) {
    let now = 10,
      checks = 0
    const db = new BudgetLedger(':memory:', () => now)
    try {
      await assert.rejects(
        run(tasks, db, 'seal', {
          ...stub,
          generate: async () => {
            if (cause === 'timeout') now += 481000
            return {
              response: JSON.stringify({ proof: 'omega', note: '' }),
              metadata: { tokens: cause === 'meter' ? undefined : cause === 'excess' ? 25001 : 20 },
            }
          },
          check: async (...args) => {
            if (cause === 'worker') throw Error('checker failed')
            const verdict = await stub.check(...args)
            if (cause === 'replay' && ++checks === 2) verdict.receipt = {}
            return verdict
          },
        }),
        /halted/,
      )
      assert.deepEqual(
        db.events(config.campaign).map((x) => x.kind),
        ['decision', 'reserve', 'settle'],
      )
      await assert.rejects(audit(tasks, db, 'seal'), /Incomplete/)
    } finally {
      db.close()
    }
  }
})
test('a false deletion control invalidates the comparison and cannot earn a team win', async () => {
  const db = new BudgetLedger(':memory:')
  try {
    await assert.rejects(
      run(tasks, db, 'seal', {
        ...stub,
        check: async (t, s, ms) => {
          if (s.kind === 'combine' && [s.base, s.step].includes('skip'))
            return { ...(await stub.check(t, s, ms)), log: 'other error' }
          return stub.check(t, s, ms)
        },
      }),
      /halted/,
    )
    await assert.rejects(audit(tasks, db, 'seal'), /Incomplete/)
  } finally {
    db.close()
  }
})
test('insufficient time for the whole block prevents any live reservation', async () => {
  let now = 0
  const db = new BudgetLedger(':memory:', () => now)
  try {
    await assert.rejects(
      run(tasks, db, 'seal', {
        ...stub,
        before: () => {
          now = 5000000
        },
      }),
      /reserve/,
    )
    assert.equal(db.events(config.campaign).length, 1)
  } finally {
    db.close()
  }
})
