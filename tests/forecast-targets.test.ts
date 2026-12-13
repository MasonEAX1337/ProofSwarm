import assert from 'node:assert/strict'
import test from 'node:test'
import { assessTarget, features, groups, split, exposure } from '../server/forecast/targets.ts'
import type { Problem } from '../shared.ts'
import { official } from '../server/official.ts'

const p: Problem = {
  id: 'A.one',
  goal: 'theorem one (x : ℕ) : x = x',
  name: 'Example',
  field: 'Open',
}
test('T01 offline preflight identifies missing inputs and never needs credentials', () => {
  assert.deepEqual(assessTarget(undefined).reasons, ['target_unavailable'])
  assert.equal(assessTarget(official[0]).status, 'blocked')
  assert.equal(assessTarget(p, { worker: false }).reasons[0], 'checker_unavailable')
  assert.equal(assessTarget(p, { definitionsReady: false }).status, 'defer')
  const a = assessTarget(p)
  assert.deepEqual(a, assessTarget(p))
  assert.equal(a.status, 'eligible')
  assert.equal(a.route, 'single')
  assert.equal(a.probability, null)
})
test('T02 target vectors ignore aliases, proof text, hidden outcomes and identifiers', () => {
  const b = {
    ...p,
    id: 'B.two',
    name: 'solved',
    goal: 'theorem two (x : ℕ) : x = x := by\n  rfl',
    solved: true,
  }
  assert.deepEqual(features(p), features(b))
  const c = { ...p, id: 'B.variant', goal: ': True' }
  const d = { ...p, id: 'C.other', goal: ': False' }
  const set = groups([p, b, c, d])
  assert.equal(set.get(c.id), set.get(p.id))
  assert.notEqual(set.get(d.id), set.get(p.id))
  assert.deepEqual(groups([d, c, b, p]), set)
  const sealed = split([p, b, c, d], 'seed', new Set([p.id]), [[c.id, d.id]])
  assert.ok(sealed.every((row) => row.split === 'development'))
  assert.throws(() => split([p, p], 'seed', new Set()))
})
test('T03 comparison requires actual exposure and useful decision boundaries', () => {
  for (const hits of [[], [0, 0]]) assert.equal(exposure('memory', 6, hits).possible, false)
  assert.equal(exposure('allocation', 3).possible, false)
  assert.equal(exposure('diagnostics', 1).possible, false)
  assert.equal(exposure('allocation', 4).possible, true)
  const m = exposure('memory', 6, [0, 1])
  assert.equal(m.reachable, 1)
  assert.equal(m.reverified, null)
  assert.equal(m.used, null)
  assert.equal(assessTarget(p, { calls: 1, hits: 0 }).route, 'single')
  assert.equal(assessTarget(p, { calls: 0 }).status, 'defer')
})
