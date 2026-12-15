import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { sha } from '../verifier/official/pins.ts'
import { cost } from '../benchmarks/minif2f/budget-study.ts'
import { errorSites, localize } from '../benchmarks/minif2f/diagnostic-localization.ts'
import { config, route, run, schedule, summarize } from '../benchmarks/minif2f/diagnostic-study.ts'
import { fixtures, synthetic } from '../benchmarks/minif2f/phase12.ts'
import { rehearse } from '../benchmarks/minif2f/phase13.ts'
import { promptFor } from '../benchmarks/minif2f/targeted-study.ts'
import { splice } from '../benchmarks/minif2f/targeted.ts'
import { candidate } from '../benchmarks/minif2f/verify.ts'

const t = fixtures()[0].task
const raw = 'classical\nhave h₁ : n = 0 := by\n  exact missing\n\nexact ⟨h₁, trivial⟩'
const code = (proof: string) => candidate(t, { kind: 'direct', proof })
const log = 'Unknown identifier `missing`'
const verdict = (proof = raw, text = log) => ({ ok: false, source: sha(code(proof)), log: text })

test('map exact worker lines through multiline headers, with no downgrade if a site is missing', () => {
  const proof = raw.replace('by\n  exact missing', 'by exact missing')
  const text = code(proof)
  const lines = text.split('\n')
  const i = lines.findIndex((l) => l.includes('missing'))
  const pos = { line: i + 1, column: Array.from(lines[i].split('missing')[0]).length }
  const m = {
    pos,
    endPos: { ...pos, column: pos.column + 7 },
    fileName: 'Helper.lean',
    data: log,
    severity: 'error',
  }
  const sites = errorSites(text, proof, log, JSON.stringify(m))
  assert.deepEqual(sites, [{ line: 1, last: 1, column: pos.column - 2 }])
  assert.equal(localize(t, proof, { ...verdict(proof), sites })?.name, 'h₁')
  for (const out of [
    'bad',
    JSON.stringify({ ...m, fileName: 'Other' }),
    JSON.stringify({ ...m, data: 'wrong' }),
    JSON.stringify({ ...m, pos: { ...pos, line: 1 } }),
    JSON.stringify({ ...m, endPos: { ...pos, column: 999 } }),
  ]) {
    const bad = errorSites(text, proof, log, out)
    assert.deepEqual(bad, [])
    assert.equal(localize(t, proof, { ...verdict(proof), sites: bad }), null)
  }
})
test('reject changes of source and locations in the header, suffix, or multiple regions', () => {
  const s = { line: 2, column: 8, last: 2 }
  for (const failure of [
    { ...verdict(), source: sha('else') },
    { ...verdict(), ok: true },
    { ...verdict(), limit: 'memory' },
    { ...verdict(), sites: [s, { ...s, line: 4, last: 4 }] },
    { ...verdict(), sites: [{ ...s, last: 4 }] },
    { ...verdict(), sites: [{ line: 1, column: 2, last: 1 }] },
    { ...verdict(), sites: [{ ...s, column: 999 }] },
  ])
    assert.equal(localize(t, raw, failure), null)
  assert(localize(t, raw, { ...verdict(), sites: [s] }))
})
test('text anchors require agreement, word boundaries, named usage and a safe splice', () => {
  const g = localize(t, raw, verdict())!
  assert.equal(g.name, 'h₁')
  assert.equal(splice(t, raw, g, 'exact a'), raw.replace('exact missing', 'exact a'))
  for (const proof of [
    raw.replace('missing', 'missingLong'),
    raw.replace('trivial', 'missing'),
    raw.replace('⟨h₁', '⟨h₁x'),
    raw.replace('have', '  have'),
    raw.replace('missing', 'missing; trivial').replace(':= by', ':= by skip;'),
  ]) {
    assert.equal(localize(t, proof, verdict(proof)), null)
  }
  const two = raw
    .replace('classical', 'have b : True ∧ True := by exact other')
    .replace('trivial', 'b.left')
  assert.equal(localize(t, two, verdict(two, log + '\nUnknown constant `other`')), null)
  for (const msg of [
    'Type mismatch: After simplification, term\n  missing\nhas type',
    'unsolved goals\n⊢ n = 0',
    '`missing` made no progress',
  ])
    assert.deepEqual(localize(t, raw, verdict(raw, msg)), g)
  assert.equal(localize(t, raw, verdict(raw, log.padEnd(4000))), null)
})
test('screen charges all offers, deduplicates families and declines conflicting coordinates', () => {
  const parents = fixtures(20).map((c) => ({ ...c, log: 'Unknown identifier `fail`' }))
  const v = route([parents[0], ...parents, { ...parents[3], sites: [] }])
  assert.deepEqual([v.scanned, v.hits.length, v.families, v.cases.length], [22, 21, 20, 18])
  assert.equal(route(parents.slice(0, 11)).cases.length, 6)
  assert.throws(() => schedule(parents.slice(0, 11)))
  assert.throws(() => schedule([...parents.slice(0, 11), parents[0]]))
})
test('both prompts identify uncertainty and order balances within adjacent triples', () => {
  const items = schedule(fixtures(18))
  for (const { order, index, c } of items) {
    assert.deepEqual(order, items[index - (index % 3)].order)
    if (index % 6 === 3) assert.notEqual(order[0], items[index - 1].order[0])
    const text = order.map((a) => promptFor(c, a, true))
    assert(text.every((s) => s.includes('not been validated') && !s.includes('Lean checked that')))
    assert.equal(
      text[0].slice(0, text[0].lastIndexOf('\n')),
      text[1].slice(0, text[1].lastIndexOf('\n')),
    )
  }
})
const entry = (activeMs: number) => ({
  status: 'verified',
  issue: null,
  cost: { ...cost(), calls: 1, activeMs, tokens: 11000 },
})
test('the deadline counts only completed verification and never uses future results to select the cap', () => {
  const rows = fixtures(18).map((c, i) => ({
    index: i,
    phase: 0,
    family: c.task.family,
    target: c.task.statementHash,
    first: 'whole' as const,
    results: { targeted: entry(20000 + i), whole: entry(30000) },
    settledMs: { targeted: 15000 * (i + 1), whole: 15000 * (i + 1) + 1 },
  }))
  const cap = 18 * config.wallPerTask
  const report = () => summarize(rows, 18, 3, { targeted: cap, whole: cap + 1 }, 'complete')
  const x = report()
  assert.deepEqual(x.deadline, {
    ms: cap,
    targeted: { settled: 18, verified: 18 },
    whole: { settled: 17, verified: 17 },
  })
  assert.equal(x.totals.targeted.used.activeMs, 360156)
  assert.equal(x.fixed.whole.used.calls, 15)
  assert.equal(x.joint.whole.used.calls, 12)
  assert(x.signal && x.supported && !x.enabled)
  assert(!summarize(rows, 18, 3, { targeted: cap, whole: cap + 1 }, 'reserve').signal)
  rows[0].results.targeted.status = 'rejected'
  assert(!report().signal)
})
test('three writers, zero proposals, early closure and exact re-audit', async () => {
  assert.deepEqual(await rehearse(), {
    writers: 24,
    closed: 24,
    checks: 24,
    providerCalls: 0,
    peak: 3,
  })
  const db = new BudgetLedger(':memory:'),
    cases = fixtures(12)
  try {
    const { env } = synthetic('panel')
    const outcome = await run(db, cases, 'scope', 'panel', 5, env)
    assert.equal(outcome.stop, 'complete')
    assert.equal(outcome.physical.calls, 24)
    await assert.rejects(run(db, cases, 'scope', 'panel', 5, env), /Already started/)
    await assert.rejects(run(db, cases, 'scope', 'panel', 6))
    await assert.rejects(run(db, cases, 'changed', 'panel', 5))
    assert.deepEqual(outcome, await run(db, cases, 'scope', 'panel', 5))
  } finally {
    db.close()
  }
})
