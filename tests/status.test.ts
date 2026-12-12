import { test } from 'node:test'
import assert from 'node:assert/strict'
import { counters } from '../server/study-status.ts'
import { sha } from '../verifier/official/pins.ts'
test('study dashboard exposes only aggregate counters and separates replay from proposal', () => {
  let prev: string | null = null
  const data = [
    { type: 'start', stage: 'pilot', approval: { tokenLimit: 20 } },
    { type: 'slot', slot: { code: 'private', tokens: 15, result: 'accepted' } },
    { type: 'slot', slot: { result: 'fault', log: 'private' } },
    { type: 'slot', slot: { result: 'unspent' } },
  ]
    .map((event) => {
      const line = JSON.stringify({ prev, ...event })
      prev = sha(line)
      return line
    })
    .join('\n')
  const summary = counters(data, 'pilot')
  assert.equal(summary.slots, 2)
  assert.equal(summary.tokens, 15)
  assert.ok(summary.fault)
  assert.equal(summary.verified, 0)
  assert.ok(!JSON.stringify(summary).includes('private'))
  assert.throws(() => counters(data.replace('private', 'edited'), 'pilot'))
  assert.throws(() => counters(data, 'study'))
})

test('follow-up journals cannot enter the main comparison', () => {
  const start = JSON.stringify({
    type: 'start',
    prev: null,
    stage: 'revision',
    approval: { tokenLimit: 500 },
  })
  assert.equal(counters(start, 'revision').limit, 500)
  assert.throws(() => counters(start, 'study'))
  assert.throws(() => counters(start, 'pilot'))
})
