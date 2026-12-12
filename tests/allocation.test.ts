import { test } from 'node:test'
import assert from 'node:assert/strict'
import { selectBranch, creditReuse, reward } from '../server/allocation.ts'
import { Knowledge } from '../server/knowledge.ts'
import { byId } from '../server/official.ts'

test('unequal intermediate rewards change allocation before a final proof', () => {
  const visits = [
    { branch: 0, score: reward('invalid') },
    { branch: 1, score: reward('newLemma') },
    { branch: 2, score: reward('duplicate') },
  ]
  assert.equal(selectBranch('adaptive', visits.slice(0, 2), 3), 2)
  assert.equal(selectBranch('adaptive', visits, 3), 1)
  assert.equal(selectBranch('collaborative', visits, 3), 0)
  creditReuse(
    visits,
    new Map([
      ['key', 1],
      ['ignored', 0],
    ]),
    new Set(['key', 'key', 'restored']),
  )
  assert.deepEqual(
    visits.map((c) => c.score),
    [0, 5, -1],
  )
  assert.equal(reward('goal'), 10)
})
test('empty memory and incompatible records do not authorize proof reuse', async () => {
  const db = new Knowledge(':memory:')
  const target = byId('OeisA158110.a_0')!
  try {
    assert.deepEqual(db.search(target, target.goal), [])
    assert.throws(() => db.record(target, 'run', 1, [], new Set(['absent'])))
    await assert.rejects(db.restore(target, ['absent']))
    assert.deepEqual(await db.restore(target, []), [])
    assert.deepEqual(await db.retrieve(target, target.goal), [])
  } finally {
    db.close()
  }
})
