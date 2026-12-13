import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BudgetLedger, type Reservation } from '../server/forecast/ledger.ts'
import { choose, type Feedback } from '../server/forecast/policy.ts'

const caps = { calls: 5, seconds: 60, tokens: 500 }
const options = {
  remaining: caps,
  slot: { calls: 1, seconds: 20, tokens: 200 },
  mode: 'guarded' as const,
  auxiliary: true,
  width: 1,
  feedback: [] as Feedback[],
}
test('T09 shadow never changes a feasible wave, success ends the search', () => {
  const shadow = choose({ ...options, mode: 'shadow', width: 2, auxiliary: false })
  assert.equal(shadow.actual, 'continue')
  assert.equal(shadow.recommended, 'probe')
  assert.equal(choose({ ...options, solved: true }).actual, 'complete')
  assert.equal(choose({ ...options, width: 3 }).actual, 'defer')
})
test('T10 protect final budget in every resource and avoid duplicate attempts', () => {
  for (const remaining of [
    { ...caps, seconds: 35 },
    { ...caps, tokens: 300 },
    { ...caps, calls: 1 },
  ]) {
    assert.equal(choose({ ...options, remaining }).actual, 'switch')
  }
  const miss = { script: '  simp  ', diagnostic: 'unsolved goals', key: 'goal', success: false }
  assert.equal(choose({ ...options, feedback: [miss, { ...miss, script: 'simp' }] }).actual, 'stop')
  assert.equal(choose({ ...options, mode: 'shadow', feedback: [miss, miss] }).actual, 'continue')
  assert.equal(choose({ ...options, mode: 'baseline', feedback: [miss, miss] }).actual, 'continue')
})
const request: Reservation = {
  campaign: 'demo',
  run: 'one',
  scope: 'pinned',
  at: 0,
  caps,
  runCaps: caps,
  width: 2,
  perCallTokens: 200,
  minSeconds: 10,
  context: { mode: 'shadow' },
}
test('T11 atomic campaign and run limits survive competing starts, interrupted writers and stale resume', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'ledger-test-'))
  const path = join(tmp, 'budget.sqlite')
  let time = 10000
  const a = new BudgetLedger(path, () => time),
    b = new BudgetLedger(path, () => time)
  try {
    const ticket = a.reserve(request)
    assert.equal(ticket.remaining.calls, 3)
    assert.throws(() => b.reserve(request), /unsettled/)
    assert.throws(() => b.reserve({ ...request, run: 'two' }), /unsettled/)
    a.close()
    assert.throws(() => b.reserve(request), /unsettled/)
    time += 12000
    const receipt = b.settle(ticket, [{ tokens: 120 }, { tokens: 180 }])
    assert.equal(receipt.remaining.seconds, 48)
    assert.deepEqual(receipt.remaining, { calls: 3, tokens: 200, seconds: 48 })
    assert.throws(() => b.settle(ticket, [{ tokens: 1 }, { tokens: 1 }]), /settled/)
    assert.throws(() => b.reserve(request), /position/)
    assert.throws(() => b.reserve({ ...request, at: 2, scope: 'changed' }), /scope/)
    assert.throws(() => b.reserve({ ...request, run: 'two' }), /reserve/)
    const last = b.reserve({ ...request, at: 2, width: 1 })
    assert.equal(b.settle(last, [{ tokens: 250 }]).reason, 'token_overrun')
    assert.throws(() => b.reserve({ ...request, at: 3, width: 1 }), /token_overrun/)
    assert.equal(b.events('demo').filter((x) => x.kind === 'reserve').length, 2)
  } finally {
    b.close()
    rmSync(tmp, { recursive: true, force: true })
  }
})
test('T11 unknown usage, strict metering, expired deadlines and sealed inputs fail closed', () => {
  let clock = 0
  const a = new BudgetLedger(':memory:', () => clock)
  try {
    assert.throws(() => a.reserve({ ...request, strictTokens: true }), /strict/)
    let t = a.reserve(request)
    assert.equal(a.settle(t, [{ tokens: 1 }, { tokens: null }]).remaining.tokens, null)
    assert.throws(() => a.reserve({ ...request, at: 2 }), /unknown_usage/)
    t = a.reserve({ ...request, campaign: 'other' })
    a.settle(t, [{ tokens: 0 }, { tokens: 0 }])
    clock = 70000
    assert.throws(() => a.reserve({ ...request, campaign: 'other', at: 2 }), /time_overrun/)
  } finally {
    a.close()
  }
})

test('T10 checker challenge nonces do not disguise an unchanged failure', () => {
  const failure = (c: string) => ({
    script: 'simp',
    key: 'goal',
    success: false,
    diagnostic: 'unsolved goals\nOMA_AUDIT_' + c.repeat(32),
  })
  assert.equal(choose({ ...options, feedback: [failure('a'), failure('b')] }).actual, 'stop')
  assert.equal(
    choose({
      ...options,
      feedback: [failure('a'), { ...failure('a'), diagnostic: 'type mismatch' }],
    }).actual,
    'continue',
  )
})

test('T11 a per-run overrun stops even a larger campaign and cannot be bypassed by selecting another target', () => {
  const db = new BudgetLedger(':memory:')
  try {
    const cfg = { ...request, caps: { ...caps, tokens: 5000 } }
    const receipt = db.settle(db.reserve(cfg), [{ tokens: 490 }, { tokens: 240 }])
    assert.equal(receipt.reason, 'token_overrun')
    assert.throws(() => db.reserve({ ...cfg, run: 'another' }), /overrun/)
  } finally {
    db.close()
  }
})
