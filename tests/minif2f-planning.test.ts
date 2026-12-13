import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fixedPlan } from '../benchmarks/minif2f/planning.ts'

test('fixed design is conditional on discordances and resists impossible assumptions', () => {
  for (const [n, d, g] of [
    [0, 0, 0],
    [5, 0.1, 0.2],
    [3, 1.1, 1],
    [1, 0, -1],
  ])
    assert.throws(() => fixedPlan(n, d, g))
  assert(fixedPlan(50, 0, 0).every((x) => x.detect + x.reverse === 0))
  const fair = fixedPlan(1200, 0.3, 0)
  assert(fair.every(({ detect, reverse }) => detect === reverse && detect + reverse <= 0.05))
  const sweep = fixedPlan(6, 1, 1)
  assert(sweep.slice(0, 5).every((x) => x.detect === 0))
  assert.deepEqual(sweep[5], { families: 6, detect: 1, reverse: 0 })
})

test('fixed design matches direct enumeration including the 8–1 split', () => {
  // Over nine families, extreme splits are 6–0, 7–0, 8–0, 9–0 and 8–1.
  // The three elementary outcomes have probabilities 3/8, 1/8 and 1/2.
  let detect = 0,
    reverse = 0
  function count(w: number, l: number, n: number, mass: number) {
    if (n === 0) {
      if ((w >= 6 && !l) || w === 8) detect += mass
      if ((l >= 6 && !w) || l === 8) reverse += mass
      return
    }
    count(w + 1, l, n - 1, (mass * 3) / 8)
    count(w, l + 1, n - 1, mass / 8)
    count(w, l, n - 1, mass / 2)
  }
  count(0, 0, 9, 1)
  assert.deepEqual(fixedPlan(9, 0.5, 0.25).at(-1), { families: 9, detect, reverse })
})
