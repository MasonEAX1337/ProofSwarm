import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allocate, errorCount, type Observation } from '../server/campaign/call-allocation.ts'

const attempt = (role: string, errors: number, seq: number, tokens = 24000): Observation => ({
  role,
  errors,
  source: 'source-' + seq,
  tokens,
})
const solo = [9, 8, 6, 5, 6, 4].map((n, i) => attempt('solo', n, i))
const dual = [9, 8, 7, 8, 4, 2].map((n, i) => attempt(i % 2 ? 'right' : 'left', n, i))
const open = { arm: 'solo', elapsedMs: 1500000, state: 'checked', history: solo } as const

test('continue one productive session beyond six calls, reevaluate after every wave and stop on success', () => {
  const more = allocate(open)
  assert.deepEqual(more.roles, ['solo'])
  assert.equal(more.reservedTokens, 65000)
  const history = [...solo, attempt('solo', 4, 6)]
  assert.equal(allocate({ ...open, history }).reason, 'stalled')
  assert.equal(allocate({ ...open, history, state: 'verified' }).reason, 'verified')
  assert.equal(allocate({ ...open, history: solo.slice(0, 5) }).reason, 'baseline')
})
test('width adapts to evidence and actual remaining headroom without pooling histories', () => {
  const parallel = { ...open, arm: 'independent' as const, history: dual }
  assert.deepEqual(allocate(parallel).roles, ['left', 'right'])
  const one = dual.map((x, i) => (i === 5 ? { ...x, errors: 10 } : x))
  assert.deepEqual(allocate({ ...parallel, history: one }).roles, ['left'])
  const tight = dual.map((x) => ({ ...x, tokens: 49000 }))
  assert.deepEqual(allocate({ ...parallel, history: tight }).roles, ['right'])
  const expensive = solo.map((x, i) => ({ ...x, tokens: i === 5 ? 84000 : 47000 }))
  assert.equal(allocate({ ...open, history: expensive }).reason, 'reserve')
  assert.equal(allocate({ ...open, elapsedMs: 4200001 }).reason, 'reserve')
})
test('cooperation can spend one extension on the planner after a checked fact, never on a repeated invalid helper', () => {
  const history: Observation[] = [
    { role: 'planner', tokens: 12000 },
    { role: 'lemma0', tokens: 12000 },
    { role: 'lemma1', tokens: 15000 },
    { role: 'lemma0', tokens: 15000 },
    { role: 'lemma1', tokens: 18000, confirmed: true },
    attempt('planner', 4, 5),
  ]
  const input = { ...open, arm: 'cooperative' as const, history }
  assert.deepEqual(allocate(input).roles, ['planner'])
  assert.equal(
    allocate({ ...input, history: [...history, attempt('planner', 4, 6)] }).reason,
    'stalled',
  )
  assert.equal(
    allocate({ ...input, history: history.map((x) => ({ ...x, confirmed: false })) }).reason,
    'stalled',
  )
})
test('incomplete diagnostics, repeated scripts, faults and exhausted allowances cannot earn new calls', () => {
  assert.equal(
    errorCount(
      'does not compile\nOMASubmission_44.lean:1:1: error: first\nOMASubmission_44.lean:2:9: error: another',
    ),
    2,
  )
  assert.equal(errorCount('does not compile\n' + 'x'.repeat(6000)), undefined)
  assert.equal(errorCount('does not compile\nerror: no location'), undefined)
  assert.equal(allocate({ ...open, state: 'fault' }).reason, 'integrity')
  for (const tokens of [null, -1, NaN, Infinity, 0])
    assert.equal(
      allocate({ ...open, history: [...solo, { role: 'solo', tokens }] }).reason,
      'integrity',
    )
  assert.equal(allocate({ ...open, history: [...solo, attempt('solo', 1, 0)] }).reason, 'stalled')
  assert.equal(
    allocate({ ...open, history: [...solo, { role: 'solo', tokens: 12000 }] }).reason,
    'stalled',
  )
  assert.equal(allocate({ ...open, history: [...solo, ...solo] }).reason, 'cap')
  assert.equal(
    allocate({ ...open, history: solo.map((x) => ({ ...x, tokens: 66000 })) }).reason,
    'overrun',
  )
})

test('the longer verifier deadline can narrow a two-writer extension', () => {
  const input = { ...open, arm: 'independent' as const, history: dual, elapsedMs: 3600000 }
  assert.deepEqual(allocate(input).roles, ['left', 'right'])
  assert.deepEqual(allocate({ ...input, extended: true }).roles, ['right'])
})
