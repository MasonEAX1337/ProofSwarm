import { test } from 'node:test'
import assert from 'node:assert/strict'
import { packetHeader, pairedPower, transfer } from '../benchmarks/campaign/gates.ts'
test('T17 namespace screening consumes only declaration names in the statement', () => {
  const statement = 'theorem q : Even (sample 3) ∧ Even (sample 5)'
  const source = [
    'namespace Foo',
    'def sample (x : ℕ) := something_private',
    'def unused := secret',
    'theorem answer : True := by trivial',
  ].join('\n')
  assert.equal(packetHeader('Foo.q', statement, source), 'namespace Foo\ndef sample')
  for (const input of [
    source + '\nend Foo',
    source + '\nnamespace Foo',
    source.replace('namespace Foo', 'namespace Other'),
    source.replace('def sample', '-- def sample'),
  ])
    assert.equal(packetHeader('Foo.q', statement, input), '')
})
test('T17 scripting and diagnostic sharing do not constitute mathematical transfer', () => {
  const x = { solved: 1, author: 1, consumer: 3, seen: true, referenced: true, required: true }
  assert(transfer(x))
  for (const e of [
    { solved: 0 },
    { consumer: 0 },
    { consumer: 1 },
    { seen: false },
    { referenced: false },
    { required: false },
  ])
    assert(!transfer({ ...x, ...e }))
})
test('T18 exact two-sided paired rejection requires at least six discordant independent families', () => {
  assert.equal(pairedPower(5, 1, 1), 0)
  assert.equal(pairedPower(6, 1, 1), 1)
  assert(Math.abs(pairedPower(6, 1, 0) - 2 / 64) < 1e-12)
  assert(pairedPower(100, 0.2, 0.05) < 0.8)
  assert(pairedPower(1000, 0.2, 0.05) > 0.8)
  assert.throws(() => pairedPower(1, 0.01, 0.05))
})
