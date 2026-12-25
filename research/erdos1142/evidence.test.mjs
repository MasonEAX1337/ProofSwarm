import test from 'node:test'
import assert from 'node:assert/strict'
import { certificate, audit } from './evidence.mjs'
import { check, bands, survivors } from './math.mjs'

test('only the reviewed certificate can enter the worker', () => {
  assert.match(certificate(), /theorem OMA\.solution/)
  assert.throws(() => certificate('theorem fake : True := by trivial'))
})
test('all paired outcomes and all charges', () => {
  assert.deepEqual(
    audit().map((a) => [a.solved, a.total_tokens]),
    [
      [5, 3355581],
      [4, 2450218],
      [4, 3724731],
    ],
  )
})
test('strict powers, nonprimes, and the inclusive 44-bit bound', () => {
  assert.deepEqual(
    check(4).map((x) => x.diff),
    [2],
  )
  assert.deepEqual(
    check(105).map((x) => x.diff),
    [103, 101, 97, 89, 73, 41],
  )
  assert.equal(check(3)[0].factor, 1)
  for (const n of [0, 2, 3.5, NaN, 2 ** 44 + 1]) assert.throws(() => check(n))
  assert.equal(check(2 ** 44)[0].factor, 2)
  assert.deepEqual(
    Array.from({ length: 104 }, (_, i) => i + 3).filter((n) => check(n).every((x) => !x.factor)),
    survivors,
  )
  assert.equal(bands.length, 6)
})

import { enumerate } from './evidence.mjs'
import { readFileSync } from 'node:fs'

test('compute every residual witness without the Lean masks', () => {
  assert.equal(enumerate(), 232707)
})

test('all 18 reported outcomes, times and usage match the paper', () => {
  const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')
  const paper = read('paper.html')
  const table = paper.split('<table>')[2].split('</table>')[0]
  const rows = table.split('<tr').slice(2)
  assert.equal(rows.length, 6)
  const panel = read('panel.csv').trim().split('\n').slice(1)
  for (const line of panel) {
    const data = line.split(',')
    const row = rows.find((r) => r.includes(data[0]))
    const cell = row
      .split('<td>')
      [2 + ['swarm', 'solo', 'independent'].indexOf(data[2])].split('</td>')[0]
    const seconds = Math.round(+data[16] / 1000)
    const pad = (x) => String(x).padStart(2, '0')
    assert.equal(cell.includes('<em>'), data[4] === 'reserve')
    assert.equal(
      cell.replace(/<[^>]+>/g, ''),
      Number(data[14]).toLocaleString('en-US') +
        ' · ' +
        pad(Math.floor(seconds / 60)) +
        ':' +
        pad(seconds % 60),
    )
    if (data[2] === 'swarm') assert.equal(row.includes(' *</td>'), data[5] === 'True')
  }
  for (const r of audit()) {
    const seconds = Math.round(r.elapsed_ms / 1000)
    const totals = [r.calls, r.input, r.cached_input, r.output, r.reasoning_in_output].map((n) =>
      n.toLocaleString('en-US'),
    )
    const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map((x, i) => (i ? String(x).padStart(2, '0') : x))
      .join(':')
    assert(paper.includes([...totals, time].join('</td><td>')))
    assert(paper.includes(r.total_tokens.toLocaleString('en-US')))
  }
})
