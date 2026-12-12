import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { boundary, checkOom, checkRepair } from '../benchmarks/study/interruption.ts'
import { sha } from '../verifier/official/pins.ts'
import { counters } from '../server/study-status.ts'

test('a reviewed container kill requires a matching timed Docker event sequence', () => {
  const slot = { checking: 1797075618350, ended: 1797075667050 }
  const log = ['create', 'attach', 'start', 'oom', 'die', 'destroy']
    .map(
      (event, i) =>
        slot.checking +
        i +
        '000000 ' +
        event +
        ' proofswarm-aaaaaaaa-aaaa-bbbb-cccc-222222222222 proofswarm-mathlib:4.33.1 ' +
        (event === 'die' ? '1' : '<no value>'),
    )
    .join('\n')
  checkOom(log, slot)
  for (const wrong of [
    log.replace('oom', 'die'),
    log.replace('aaaa', 'bbbb'),
    log.replace('4.33.1', '4.19.0'),
    log.split('\n').slice(1).join('\n'),
    log + '\n' + log,
  ])
    assert.throws(() => checkOom(wrong, slot))
  assert.throws(() => checkOom(log, { ...slot, checking: slot.checking + 1 }))
  assert.throws(() => checkOom(log, { ...slot, ended: slot.checking + 2 }))
})

test('only advance to matched boundaries and preserve the live study loop', () => {
  for (const start of [30, 31, 32]) assert.equal(boundary(start, 1, 72), 33)
  assert.equal(boundary(32, 2, 72), 36)
  assert.equal(boundary(72, 1, 72), 72)
  assert.throws(() => boundary(73, 1, 72))
  const runner = readFileSync('benchmarks/study/execute.mjs', 'utf8')
  checkRepair(['benchmarks/study/report.mjs'], runner, runner)
  assert.throws(() => checkRepair(['server/mathlib.ts'], runner, runner))
  assert.throws(() =>
    checkRepair([], runner, runner.replace('settings.model, timeout', 'different, timeout')),
  )
})

test('a reviewed checker fault stays visible after continuation without charging unspent slots', () => {
  let prev: string | null = null
  const events = [
    { type: 'start', stage: 'study', approval: { tokenLimit: 100 } },
    { type: 'reserve', slots: [{}, {}] },
    { type: 'slot', slot: { result: 'fault', tokens: 10 } },
    { type: 'slot', slot: { result: 'unspent' } },
    { type: 'outcome', fault: 'killed' },
    { type: 'adjudication', decision: 'retain-checker-oom' },
    { type: 'checkpoint' },
  ].map((e) => {
    const line: string = JSON.stringify({ prev, ...e })
    prev = sha(line)
    return line
  })
  const before = counters(events.slice(0, -2).join('\n'), 'study')
  assert.ok(before.fault)
  const after = counters(events.join('\n'), 'study')
  assert.deepEqual(
    [after.slots, after.tokens, after.reviewedFaults, after.fault, after.checkpoint],
    [1, 10, 1, false, true],
  )
})
