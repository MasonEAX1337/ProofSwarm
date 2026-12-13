import assert from 'node:assert/strict'
import { test } from 'node:test'
import { uncertainty } from '../benchmarks/minif2f/intervals.ts'

test('paired sensitivity intervals stay nondegenerate on ties, use discordant trials only, and reverse with policy labels', () => {
  const ties = uncertainty({ offered: 23, handoffOnly: 0, retryOnly: 0 })
  assert.equal(ties.handoffShareOfDiscordances95, null)
  assert(ties.conservativeGain95[0] < 0 && ties.conservativeGain95[1] > 0)
  assert(Math.abs(ties.conservativeGain95[1] - (1 - 0.0125 ** (1 / 23))) < 1e-12)
  const strong = uncertainty({ offered: 23, handoffOnly: 6, retryOnly: 0 })
  assert(Math.abs(strong.handoffShareOfDiscordances95![0] - 0.025 ** (1 / 6)) < 1e-12)
  assert.equal(strong.handoffShareOfDiscordances95![1], 1)
  const reversed = uncertainty({ offered: 23, handoffOnly: 0, retryOnly: 6 })
  assert.equal(strong.conservativeGain95[1], -reversed.conservativeGain95[0])
  assert.throws(() => uncertainty({ offered: 2, handoffOnly: 2, retryOnly: 1 }))
})

import { missingRange } from '../benchmarks/minif2f/intervals.ts'
test('unresolved families widen the full-sample sensitivity range in either direction', () => {
  assert.deepEqual(missingRange(20, { offered: 18, retryOnly: 2, handoffOnly: 3 }), [
    -1 / 20,
    3 / 20,
  ])
  assert.deepEqual(missingRange(20, { offered: 20, retryOnly: 2, handoffOnly: 3 }), [
    1 / 20,
    1 / 20,
  ])
  assert.deepEqual(missingRange(20, { offered: 0, retryOnly: 0, handoffOnly: 0 }), [-1, 1])
  assert.throws(() => missingRange(1, { offered: 2, retryOnly: 1, handoffOnly: 0 }))
})
