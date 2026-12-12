import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shortlist } from '../benchmarks/team/selection.ts'

test('scheduling and transfer use disjoint families and keep related declarations paired', () => {
  const pool = ['Number Theory', 'Combinatorics'].flatMap((domain, i) =>
    Array.from({ length: 5 }, (_, j) => 'fixture' + i + j).flatMap((family) =>
      ['a', 'b'].map((id) => ({
        item: {
          id: family + '.' + id,
          module: 'FormalConjectures.' + family,
          label: 'Known',
          domain,
        },
        packet: { statement: 'theorem ' + id + ' : ' + family + ' ' + id, definitions: '' },
      })),
    ),
  )
  const s = shortlist(pool)
  assert.deepEqual(s, shortlist([...pool].reverse()))
  assert.equal(s.scheduling.length, 5)
  assert.equal(s.memory.length, 4)
  const reserved = new Set(s.scheduling.map((x) => x.item.module))
  for (const { training: a, evaluation: b } of s.memory) {
    assert.equal(a.item.module, b.item.module)
    assert.notEqual(a.item.id, b.item.id)
    assert.ok(!reserved.has(a.item.module))
    reserved.add(a.item.module)
  }
  assert.equal(reserved.size, 9)
  assert.throws(() =>
    shortlist(pool.map((c) => ({ ...c, packet: { ...c.packet, statement: 'theorem t : p' } }))),
  )
  assert.throws(() => shortlist(pool.map((c) => ({ ...c, item: { ...c.item, label: 'Open' } }))))
})
