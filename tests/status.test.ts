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

function studyEvents(events: object[]) {
  let prev: string | null = null
  return [{ type: 'start', stage: 'study', approval: { tokenLimit: 500 } }, ...events]
    .map((event) => {
      const line: string = JSON.stringify({ prev, ...event })
      prev = sha(line)
      return line
    })
    .join('\n')
}

test('usage appears at proposal time and is counted once after checking', () => {
  const slot = { index: 1, tokens: 15, code: 'private' }
  const proposal = { type: 'proposal', run: 'private', slot }
  const verdict = { type: 'slot', run: 'private', slot: { ...slot, result: 'rejected' } }
  const reserve = { type: 'reserve', slots: [slot] }
  assert.equal(counters(studyEvents([reserve]), 'study').reserved, 1)
  const pending = counters(studyEvents([reserve, proposal]), 'study')
  assert.ok(pending.awaitingVerdict)
  assert.deepEqual([pending.tokens, pending.slots, pending.rejected], [15, 1, 0])
  assert.ok(!JSON.stringify(pending).includes('private'))
  const checked = counters(studyEvents([reserve, proposal, verdict]), 'study')
  assert.equal(checked.reserved, 0)
  assert.ok(!checked.awaitingVerdict)
  assert.deepEqual([checked.tokens, checked.slots, checked.rejected], [15, 1, 1])
  for (const bad of [
    { ...verdict, run: 'other' },
    { ...verdict, slot: { ...slot, tokens: 16 } },
    { ...verdict, slot: { ...slot, index: 2 } },
    { type: 'end' },
  ])
    assert.throws(() => counters(studyEvents([proposal, bad]), 'study'))
})

test('a paused block and a failed replay are distinct from a finished study', () => {
  const events: object[] = [
    { type: 'slot', slot: { result: 'accepted', tokens: 10 } },
    { type: 'outcome' },
  ]
  const status = (...extra: object[]) => counters(studyEvents([...events, ...extra]), 'study')
  assert.equal(status().replayDue, 1)
  assert.equal(status({ type: 'replay', ok: false }).fault, true)
  assert.throws(() => status({ type: 'end' }))
  events.push({ type: 'replay', ok: true }, { type: 'checkpoint' })
  assert.equal(status().verified, 1)
  assert.equal(status().checkpoint, true)
  assert.equal(status().ended, false)
  assert.throws(() => status({ type: 'end' }))
  assert.equal(status({ type: 'resume' }).checkpoint, false)
})
