// A hash chain detects accidental edits. Check the meaning of each record as well.
import assert from 'node:assert/strict'
import type { Settings } from './adapters.ts'

type Entry = Record<string, unknown>

export function checkMeter(settings: Settings, slot: Entry) {
  for (const [observed, expected] of [
    [slot.observedModel, settings.model],
    [slot.observedEffort, settings.effort],
  ]) {
    if (observed !== null && observed !== undefined)
      assert.equal(observed, expected, 'Inference mismatch')
  }
  const { tokens, cached, output } = slot
  assert.ok(typeof tokens === 'number' && Number.isSafeInteger(tokens) && tokens > 0)
  assert.ok(typeof cached === 'number' && Number.isSafeInteger(cached) && cached >= 0)
  assert.ok(typeof output === 'number' && Number.isSafeInteger(output) && output >= 0)
  assert.ok(cached + output <= tokens, 'Cache is a subset of input')
}

export function checkReservation(original: Entry, slot: Entry, proposal?: Entry) {
  const { index, branch, stage, started, history, revisionOf, inputHash } = slot
  const reserved = {
    index,
    branch,
    stage,
    state: 'active',
    started,
    history,
    inputHash,
    ...(revisionOf === undefined ? {} : { revisionOf }),
  }
  assert.deepEqual(original, reserved, 'Reservation changed')
  if (slot.result === 'malformed') {
    assert.equal(proposal, undefined)
    assert.ok(!slot.receipt && !slot.verifier && !slot.checking && !slot.code && !slot.sourceHash)
    return
  }
  assert.equal(slot.verifier, 'mathlib')
  const before = { ...slot, state: 'active' } as Entry
  for (const key of ['ended', 'checking', 'result', 'receipt', 'log']) delete before[key]
  assert.deepEqual(proposal, before, 'Proposal changed before verification')
}

export function checkAllowance(
  actual: unknown,
  limit: number,
  maxCalls: number,
  spent: number,
  calls: number,
) {
  assert.ok(Number.isSafeInteger(spent) && spent > 0 && calls > 0 && calls <= maxCalls)
  assert.deepEqual(
    actual,
    { limit, maxCalls, spent, calls },
    'Usage differs from the approved stage',
  )
}
