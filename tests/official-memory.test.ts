import { test } from 'node:test'
import assert from 'node:assert/strict'
import { officialMemoryReceipt, memoryReceipt } from '../server/mathlib.ts'
test('a wrapped Lean memory kill requires both an exact rejection and matching daemon evidence', () => {
  const id = 'Target.theorem',
    name = 'proofswarm-' + 'a'.repeat(36)
  const event = '1700000000000000001 ' + 'b'.repeat(64) + ' ' + name + ' proofswarm-mathlib:4.33.1 '
  const events = event + 'oom <no value>\n' + event + 'die 1'
  const verdict = {
    verdict: 'rejected',
    ok: true,
    errors: [],
    log: '',
    reason: 'does not compile (exit 137: killed)',
    file: 'proofs/' + id + '.lean',
    problem: id,
  }
  const check = (lines = events, v: unknown = verdict, status = 1) =>
    officialMemoryReceipt(name, lines, 1700000000000, 1700000000001, id, status, v)
  assert.deepEqual(check(), { name, events })
  assert.equal(memoryReceipt(name, events, 1700000000000, 1700000000001), undefined)
  for (const lines of [
    '',
    event + 'die 1',
    events.replace('oom', 'kill'),
    events.replace('die 1', 'die 137'),
    events.replace(name, 'other'),
    events.replace('1700000', '1800000'),
    events.replace('bbbb', 'ffff'),
    events.replace('4.33', '4.34'),
    events + '\n' + events,
  ])
    assert(!check(lines))
  for (const change of [
    { ok: false },
    { errors: ['invalid'] },
    { problem: 'other' },
    { file: 'other' },
    { reason: 'does not compile' },
    { verdict: 'accepted' },
    { verdict: 'fault' },
  ])
    assert(!check(events, { ...verdict, ...change }))
  assert(!check(events, verdict, 0))
})
