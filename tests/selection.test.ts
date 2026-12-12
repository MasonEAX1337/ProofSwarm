import { test } from 'node:test'
import assert from 'node:assert/strict'
import { followUp, shortlist, validControl } from '../benchmarks/team/selection.ts'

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
  const extra = pool.map((c) => ({
    item: { ...c.item, id: 'fresh' + c.item.id, module: 'fresh' + c.item.module },
    packet: { ...c.packet, statement: c.packet.statement + ' fresh' },
  }))
  const both = [...pool, ...extra]
  const members = (s: ReturnType<typeof shortlist>) => [
    ...s.scheduling,
    ...s.memory.flatMap((pair) => [pair.training, pair.evaluation]),
  ]
  const earlier = new Set(members(shortlist(both)).map((c) => c.item.module))
  const next = followUp(both)
  assert.deepEqual(next, followUp([...both].reverse()))
  assert.ok(members(next).every((c) => !earlier.has(c.item.module)))
  assert.throws(() => followUp(pool))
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

test('control evidence binds the statement guard, expected goal count and split', () => {
  const log = 'Proof.lean:4:1: error: unsolved goals\n⊢ 1 ≤ 2\nOMA guard: ok'
  const entry = { ok: false, log }
  assert.ok(validControl(entry))
  for (const bad of [
    undefined,
    { ok: true, log },
    { ...entry, fault: 'timeout' },
    { ok: false, log: log.replace('ok', 'failed') },
    { ok: false, log: log + '\nX: error: bad import' },
    { ok: false, log: log + '\n⊢ extra' },
  ])
    assert.ok(!validControl(bad))
  const graph = {
    steps: [
      { key: 'h1', statement: '1 ≤ 2', needs: [] },
      { key: 'h2', statement: '2 ≤ 3', needs: [] },
    ],
    roots: ['h1', 'h2'],
  }
  const split = { ok: false, graph, log: log.replace('OMA', '⊢ 2 ≤ 3\nOMA') }
  assert.ok(validControl(split, graph))
  assert.ok(!validControl(split))
  assert.ok(!validControl(split, { ...graph, roots: ['h1'] }))
  assert.ok(!validControl({ ...entry, graph }, graph))
})
