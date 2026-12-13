import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sample, audit } from '../benchmarks/minif2f/calibration.ts'
import { extract } from '../benchmarks/minif2f/panel.ts'
import { candidate } from '../benchmarks/minif2f/verify.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import { contestWorkerHash } from '../server/mathlib.ts'

const tasks = Array.from(
  { length: 6 },
  (_, i) =>
    extract('theorem amc_fixture_' + i + ' (n : ℕ) : n + ' + i + ' ≥ n := by\n  sorry', 'Valid')
      .rows[0],
)
const digest = sha('synthetic')
async function run(outcomes: string, tokens: number | undefined = 40) {
  const ledger = new BudgetLedger(':memory:')
  let calls = 0,
    checks = 0
  const io: Parameters<typeof sample>[3] = {
    before: () => {},
    propose: async (text, ms) => {
      assert(ms <= 120000 && ms > 0)
      assert(!text.includes('amc_fixture'))
      const c = outcomes[calls++]
      if (c === 'e') throw Error('No reply')
      return {
        response: JSON.stringify({ proof: c === 'i' ? 'sorry' : 'omega', note: '' }),
        metadata: { tokens: c === 'm' ? undefined : tokens },
      }
    },
    check: async (t, proof, ms) => {
      assert(ms <= 180000 && ms > 0)
      assert.equal(t, tasks[calls - 1])
      checks++
      const c = outcomes[calls - 1]
      if (c === 't') throw Error('Worker fault')
      if (c === 'n' || (c === 'r' && checks === 2)) return { ok: false, log: 'unsolved goals' }
      const log = "'candidate' does not depend on any axioms"
      return {
        ok: true,
        log,
        receipt: {
          kind: 'miniF2F',
          source: sha(candidate(t, { kind: 'direct', proof })),
          worker: contestWorkerHash,
          pins: versions,
          audit: log,
        },
      }
    },
  }
  try {
    const report = await sample(tasks, ledger, digest, io)
    audit(tasks, ledger, report, digest)
    assert.throws(() => audit(tasks, ledger, { ...report, knownTokens: 0xabcdef }, digest))
    assert.throws(() => audit([...tasks].reverse(), ledger, report, digest))
    await assert.rejects(sample(tasks, ledger, digest, io), /Already started/)
    assert.equal(calls, report.calls)
    return { ...report, checks }
  } finally {
    ledger.close()
  }
}
test('development calibration requires three initial observations, replays wins and stops on mixed outcomes', async () => {
  const r = await run('yny')
  assert.deepEqual(
    [r.reason, r.calls, r.checks, r.verified, r.rejected, r.knownTokens],
    ['mixed', 3, 5, 2, 1, 120],
  )
  const late = await run('nnny')
  assert.deepEqual([late.reason, late.calls, late.checks], ['mixed', 4, 5])
  for (const outcomes of ['yyyyyy', 'nnnnnn']) {
    const full = await run(outcomes)
    assert.deepEqual([full.reason, full.calls], ['uniform', 6])
  }
})
test('no retry after missing usage, invalid proof, failed replay, provider failure or checker fault', async () => {
  for (const [c, expected] of [
    ['m', 'unknown_usage'],
    ['i', 'format'],
    ['r', 'replay'],
    ['e', 'unknown_usage'],
    ['t', 'checker'],
  ]) {
    const r = await run(c)
    assert.deepEqual(
      [r.reason, r.calls, r.rejected, r.verified, r.rows[0].fault],
      ['fault', 1, 0, 0, expected],
    )
  }
})
test('development call admission checks remaining budget and records a post-call overrun', async () => {
  const tight = await run('nn', 64000)
  assert.deepEqual(
    [tight.reason, tight.calls, tight.knownTokens],
    ['insufficient_reserve', 2, 128000],
  )
  const over = await run('y', 150001)
  assert.deepEqual(
    [over.reason, over.checks, over.knownTokens, over.rows[0].fault],
    ['fault', 0, 150001, 'token_overrun'],
  )
})
test('a holdout anywhere in the schedule blocks the entire experiment before admission', async () => {
  const ledger = new BudgetLedger(':memory:')
  try {
    await assert.rejects(
      sample([...tasks.slice(0, -1), { ...tasks[5], split: 'Test' }], ledger, digest, {
        before: () => assert.fail(),
        propose: async () => assert.fail(),
        check: async () => assert.fail(),
      }),
      /Holdout sealed/,
    )
    assert.deepEqual(ledger.events('minif2f-development-1'), [])
  } finally {
    ledger.close()
  }
})
