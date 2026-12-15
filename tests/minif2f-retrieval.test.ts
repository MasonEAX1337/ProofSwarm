import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  catalog,
  checks,
  mentions,
  missing,
  rank,
  repairText,
  shortlist,
  signatures,
  unknowns,
} from '../benchmarks/minif2f/premises.ts'
import {
  config,
  early,
  select,
  schedule,
  summarize,
} from '../benchmarks/minif2f/retrieval-study.ts'
import { fixtures } from '../benchmarks/minif2f/phase12.ts'
import { rehearse } from '../benchmarks/minif2f/phase15.ts'
import { cost } from '../benchmarks/minif2f/budget-study.ts'

const suggestions = [{ name: 'Nat.add_comm', signature: 'Nat.add_comm (a b : ℕ) : a + b = b + a' }]
const rejection = { proof: 'exact Nat.add_com n 0', log: 'Unknown constant `Nat.add_com`' }
test('query only a literal theorem-like name at the first diagnostic', () => {
  assert.equal(missing(rejection), 'Nat.add_com')
  for (const p of [
    { ...rejection, proof: 'exact Nat.add_comm n 0' },
    { ...rejection, proof: 'exact Local.Nat.add_com n 0' },
    { ...rejection, log: 'unsolved goals\n' + rejection.log },
    { proof: 'exact h', log: 'Unknown identifier `h`' },
    { proof: 'exact Foo.bar', log: 'Invalid field `bar`' },
  ])
    assert.equal(missing(p), null)
  assert(mentions('exact Nat.add_comm.mp h', 'Nat.add_comm'))
  assert(!mentions("apply Nat.add_comm'", 'Nat.add_comm'))
  assert.deepEqual(unknowns('other error\nUnknown identifier `Foo.α`\n' + rejection.log), [
    'Foo.α',
    'Nat.add_com',
  ])
})
test('inventory and query construction reject truncation and command injection', () => {
  assert.deepEqual(catalog('PS_NAMES 4\nB\nA\nA\n_private.X\nPS_END\n'), ['A', 'B'])
  assert.throws(() => catalog('PS_NAMES 2\nA\nPS_END\n'))
  assert.throws(() => catalog('PS_NAMES 1\nA\n'))
  for (const s of [
    'a; b',
    'Nat.a\n#print axioms x',
    'x..y',
    'A.","B',
    '/- hi -/',
    '#eval',
    'x-',
    'x\r',
    '_private.test',
  ])
    assert.throws(() => checks([s]))
  assert.throws(() => checks(['A', 'A']))
  assert.throws(() => checks([]))
})
test('spelling and rare components rank near names and exclude the rejected spelling', () => {
  const names = [
    'Nat.add_com',
    'Nat.add_comm',
    'Nat.mul_comm',
    'Real.exp_add',
    'Nat.le_trans',
    'add_comm',
  ]
  const [r] = rank(names, [{ name: 'Nat.add_com', statement: 'a+b=b+a' }])
  assert.equal(r[0], 'Nat.add_comm')
  assert(!r.includes('Nat.add_com'))
})
test('only exact, bounded signatures with matching Lean source lines survive', () => {
  const info = (line: number, data: string, severity = 'information') =>
    JSON.stringify({ fileName: 'Helper.lean', severity, data, pos: { line } })
  const out = [
    info(3, 'Nat.add_comm.{u} (a b : ℕ) : a + b = b + a'),
    info(4, 'Unknown constant', 'error'),
    info(5, 'Other : True'),
    info(6, 'Long : ' + 'x'.repeat(650)),
  ].join('\n')
  const names = ['Nat.add_comm', 'Absent', 'Alias', 'Long']
  const types = signatures(names, { code: 1, out })
  assert.deepEqual(shortlist(names, types), suggestions)
  assert.throws(() => signatures(names, { code: 1, out: out.split('\n').slice(1).join('\n') }))
  assert.throws(() =>
    signatures(names, { code: 1, out: out + '\n' + info(3, 'Nat.add_comm : True') }),
  )
  assert.throws(() => signatures(names, { code: 137, out }))
})
test('allocation excludes previous families, deduplicates and balances triple order', () => {
  const parents = fixtures(33).map((c) => ({ ...c, ...rejection }))
  const alt = { ...parents[1], log: rejection.log + '\nmore' }
  const exclude = new Set([parents[0].task.family])
  const pool = select([alt, ...parents], exclude)
  assert.deepEqual(pool, select([...parents.reverse(), alt], exclude))
  assert.equal(pool.families, 32)
  const cases = pool.selected.map((c) => ({ ...c, suggestions }))
  const schedule1 = schedule(cases)
  assert.equal(schedule1.length, 30)
  assert.equal(schedule1.filter((q) => q.order[0] === 'whole').length, 15)
  for (const { c, prompts } of schedule1) {
    assert(!exclude.has(c.task.family))
    const base = repairText(c, 'whole'),
      augmented = repairText(c, 'retrieval')
    assert(augmented.startsWith(base + '\n') && augmented.includes(suggestions[0].signature))
    assert.notEqual(prompts.retrieval, prompts.whole)
    assert.equal(repairText({ ...c, suggestions: [] }, 'retrieval'), base)
  }
})
test('stop on no solves or exact futility, with no early positive verdict', () => {
  assert.equal(early(9, 30, 0, 0, 0), null)
  assert.equal(early(12, 30, 0, 0, 0), 'no-solves')
  assert.equal(early(24, 30, 0, 0, 1), null)
  assert.equal(early(27, 30, 0, 0, 1), 'unreachable')
  assert.equal(early(27, 30, 5, 0, 0), null)
  assert.equal(early(30, 30, 0, 0, 1), null)
})
test('charge lookup to retrieval alone and require full budgeted proof wins', () => {
  const record = (ok: boolean) => ({
    status: ok ? ('verified' as const) : ('rejected' as const),
    issue: null,
    cost: { ...cost(), activeMs: 10, tokens: 5, calls: 1 },
    listed: true,
    repeated: false,
    unknown: false,
    firstUnknown: false,
    sameError: false,
  })
  const rows = Array.from({ length: 18 }, (_, index) => ({
    index,
    first: 'retrieval' as const,
    phase: 1,
    target: String(index),
    family: String(index),
    results: { retrieval: record(index < 6), whole: record(false) },
    settledMs: { retrieval: index * 10 + 30, whole: index * 10 + 10 },
  }))
  const s = summarize(rows, 18, 20, { retrieval: 200, whole: 180 }, 'complete')
  assert.equal(s.totals.retrieval.used.activeMs, 200)
  assert.equal(s.joint.retrieval.used.calls, 16)
  assert.equal(s.p, 1 / 64)
  assert(s.replicate && !s.enabled)
  const partial = summarize(rows, config.max, 20, s.wall, 'reserve')
  assert.equal(partial.p, null)
  assert(!partial.replicate)
})
test('synthetic three-writer study replays without any provider', async () => {
  assert.equal((await rehearse()).providerCalls, 0)
})
