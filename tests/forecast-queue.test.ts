import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { buildQueue, queueOrder } from '../server/forecast/queue.ts'
import { Guard } from '../server/forecast/guard.ts'
import { drive } from '../server/runner.ts'

const config = {
  ids: ['PS101', 'PS102', 'PS103'],
  budget: 2,
  minutes: 2,
  calls: 3,
  seed: 'demo',
  engine: 'local',
}
test('T13 dashboard queue shares caps and remains in seeded mode without validated odds', async () => {
  const ledger = new BudgetLedger(':memory:')
  try {
    const runs = buildQueue(config, 'campaign')
    const preview = queueOrder(runs, ledger)
    assert.equal(preview.actual.length, 3)
    const first = runs.find((r) => r.id === preview.actual[0].id)!
    const worker = async () => ({ ok: false, log: 'simulated failure' })
    await drive(first, () => {}, worker, undefined, new Guard(first, ledger))
    assert.equal(first.attempts.length, 2)
    const next = queueOrder(
      runs.filter((r) => r !== first),
      ledger,
    )
    assert.equal(next.remaining.calls, 1)
    const second = runs.find((r) => r.id === next.actual[0].id)!
    await drive(second, () => {}, worker, undefined, new Guard(second, ledger))
    assert.equal(second.attempts.length, 1)
    const rest = queueOrder(
      runs.filter((r) => r !== first && r !== second),
      ledger,
    )
    assert.ok(rest.actual.every((r) => !r.eligible))
    assert.equal(rest.remaining.calls, 0)
  } finally {
    ledger.close()
  }
})
test('T13 billing, aliases and queue identity fail closed', () => {
  assert.throws(() => buildQueue({ ...config, engine: 'proof' }, 'live'))
  assert.throws(() => buildQueue({ ...config, ids: ['PS101', 'PS101'] }, 'repeat'))
  assert.throws(() => buildQueue({ ...config, ids: ['unknown'] }, 'absent'))
})
