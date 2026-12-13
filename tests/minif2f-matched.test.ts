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

import { boundedInspection } from '../benchmarks/minif2f/verify.ts'
import { sha } from '../verifier/official/pins.ts'
test('only normal, located deterministic limit errors with a final audit count as bounded rejections', () => {
  const source = candidate(tasks[0], { kind: 'direct', proof: 'omega' })
  const n = source.trimEnd().split('\n').length
  const line = source.split('\n').findIndex((s) => s === '  omega') + 1
  const error = {
    kind: 'runtime.maxRecDepth',
    severity: 'error',
    pos: { line, column: 3 },
    fileName: 'Helper.lean',
    data: 'maximum recursion depth has been reached',
  }
  const audit = {
    kind: '[anonymous]',
    severity: 'information',
    fileName: 'Helper.lean',
    data: "'candidate' depends on axioms: [sorryAx]",
    pos: { line: n, column: 0 },
  }
  const input = (msg: unknown, code = 1) => ({
    code,
    out: JSON.stringify(msg) + '\n' + JSON.stringify(audit),
  })
  const v = boundedInspection(source, input(error))
  assert(!v.ok && 'limit' in v && v.limit === error.kind && v.source === sha(source))
  assert.throws(() => boundedInspection(source, input(error, 137)))
  assert.throws(() => boundedInspection(source, input({ ...error, kind: 'other' })))
  assert.throws(() => boundedInspection(source, input({ ...error, pos: { line: 2, column: 1 } })))
  assert.throws(() => boundedInspection(source, { code: 1, out: JSON.stringify(error) }))
  assert.throws(() =>
    boundedInspection(source, input({ ...error, data: error.data + ' out of memory' })),
  )
  assert.throws(() => inspect(source, 'candidate', input(error)))
})
test('an explicit limit amendment keeps every prior charge, reuses the prior block and disallows promotion or a second restart', async () => {
  const cohort = Array.from(
    { length: 4 },
    (_, i) =>
      extract('theorem amc_case_' + i + ' (x : ℕ) : x + ' + i + ' ≥ x := by\n  sorry', 'Valid')
        .rows[0],
  )
  const db = new BudgetLedger(':memory:')
  let generated = 0
  const io: IO = {
    ...stub,
    generate: async () => ({
      response: JSON.stringify({
        proof: ++generated === 3 || generated === 4 ? 'skip' : 'omega',
        note: '',
      }),
      metadata: { tokens: 7 },
    }),
    check: async (...args) => {
      if (generated === 5) throw Error('checker')
      return stub.check(...args)
    },
  }
  try {
    await assert.rejects(run(cohort, db, 'seal', io), /halted/)
    const original = db.events(config.campaign)
    assert.equal(original.length, 11)
    const task = cohort[2]
    const limit = {
      stage: 'direct' as const,
      target: task.statementHash,
      panel: lock.digest,
      log: 'maximum recursion depth has been reached',
      limit: 'runtime.maxRecDepth',
      ok: false,
      solved: false,
      source: sha(candidate(task, { kind: 'direct', proof: 'omega' })),
    }
    const amendment = {
      confirmation: limit,
      repeat: limit,
      priorTip: original.at(-1)!.digest,
      original: 'seal',
      git: 'revision',
    }
    await assert.rejects(run(cohort, db, 'seal', io, { ...amendment, priorTip: 'wrong' }))
    await assert.rejects(
      run(cohort, db, 'seal', io, { ...amendment, repeat: { ...limit, ok: true } }),
    )
    const result = await run(cohort, db, 'seal', io, amendment)
    assert.equal(generated, 6)
    assert.equal(result.remaining?.offered, 1)
    assert.equal(result.stopped?.offered, 3)
    assert.equal(result.stats.advance, false)
    assert.equal(result.stats.physical.tokens, 42)
    assert.deepEqual(db.events(config.campaign).slice(0, 11), original)
    assert.equal((await audit(cohort, db, 'seal')).tip, result.tip)
    await assert.rejects(run(cohort, db, 'seal', io, amendment))
  } finally {
    db.close()
  }
})

import { independent, reviewUnit, totals } from '../benchmarks/minif2f/blocks.ts'
test('a measured checker deadline isolates one family, preserves its charge and cannot reopen it', async () => {
  let now = 10
  const db = new BudgetLedger(':memory:', () => now)
  try {
    const from = db.record(config.campaign, 'origin', {})
    let generated = 0
    const io: IO = {
      ...stub,
      generate: async () => {
        generated++
        return { response: JSON.stringify({ proof: 'omega', note: '' }), metadata: { tokens: 22 } }
      },
      check: async (...args) => {
        if (generated === 1) {
          now += 90000
          throw Error('Worker timed out')
        }
        return stub.check(...args)
      },
    }
    await independent(tasks, db, 'seal', from, io)
    const e = db.events(config.campaign)
    assert.equal(await reviewUnit(tasks[0], e.slice(0, 1), e.slice(1, 4), 'seal'), null)
    assert.equal((await reviewUnit(tasks[1], e.slice(0, 4), e.slice(4), 'seal'))?.staged, true)
    assert.equal(totals(e).calls, 4)
    assert.equal(totals(e).tokens, 88)
    await assert.rejects(independent(tasks, db, 'seal', from, io), /Changed ledger/)
    await assert.rejects(independent(tasks, db, 'seal', e.at(-1)!.digest, io), /Already attempted/)
    assert.equal(generated, 4)
  } finally {
    db.close()
  }
})
test('an early worker crash and an expired replay cannot be treated as an ordinary proposal deadline', async () => {
  for (const at of [1, 2]) {
    let now = 0,
      checks = 0
    const db = new BudgetLedger(':memory:', () => now)
    try {
      const from = db.record(config.campaign, 'origin', {})
      await assert.rejects(
        independent(tasks, db, 'seal', from, {
          ...stub,
          generate: async () => ({
            response: JSON.stringify({ proof: 'omega', note: '' }),
            metadata: { tokens: 7 },
          }),
          check: async (...args) => {
            if (++checks === at) {
              now += at === 2 ? 90000 : 1200
              throw Error('Worker timed out')
            }
            return stub.check(...args)
          },
        }),
        /halted: checker$/,
      )
      assert.equal(totals(db.events(config.campaign)).calls, 1)
    } finally {
      db.close()
    }
  }
})
