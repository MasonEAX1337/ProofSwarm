import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { cost, type Receipt } from '../benchmarks/minif2f/budget-study.ts'
import { fixtures, synthetic } from '../benchmarks/minif2f/phase12.ts'
import { planRepair, repairJob } from '../benchmarks/minif2f/hybrid-repair.ts'
import { compare, order, run, type RecordTurn } from '../benchmarks/minif2f/hybrid-study.ts'
import { rehearse } from '../benchmarks/minif2f/phase14.ts'

const [c] = fixtures()
const site = { line: 1, column: 2, last: 1 }
const error = {
  ok: false,
  source: c.source,
  target: c.task.statementHash,
  panel: 'panel',
  log: 'Unknown identifier `fail`',
}
const parent: Receipt = {
  proof: c.proof,
  note: '',
  checks: [{ ...error, sites: [site] }],
  usage: null,
  generationMs: 0,
  checkMs: 0,
}
const decide = (p: Receipt) => planRepair(c.task, 'panel', p)

test('confined errors allow one bound edit while the default remains unrestricted', () => {
  const plan = decide({ ...parent, checks: [{ ...error, sites: [site, site] }] })
  assert(plan?.kind === 'targeted')
  const local = repairJob(plan, 'hybrid')
  assert.equal(repairJob(plan).assemble, undefined)
  assert.equal(
    local.slot.text.slice(0, local.slot.text.lastIndexOf('\n')),
    plan.whole.text.slice(0, plan.whole.text.lastIndexOf('\n')),
  )
  assert.deepEqual(local.assemble?.('exact a'), { proof: c.proof.replace('fail', 'exact a') })
  assert.deepEqual(local.assemble?.('sorry'), { issue: 'placeholder' })
})

test('legacy hints never override missing or inconsistent compiler coordinates', () => {
  for (const sites of [
    undefined,
    [],
    [site, { ...site, line: 2, last: 2 }],
    [{ ...site, last: 2 }],
    [{ ...site, line: 0, last: 0 }],
    [{ ...site, column: -1 }],
    [{ ...site, column: 400 }],
    [{ ...site, last: 100 }],
    Array(101).fill(site),
  ]) {
    const p = decide({ ...parent, checks: [{ ...error, sites }] })
    assert.equal(p?.kind, 'whole')
    assert.deepEqual(repairJob(p!, 'hybrid'), repairJob(p!))
  }
})

test('no repair for a success, missing result, invalid response or inconclusive check', () => {
  for (const p of [
    { ...parent, checks: [{ ...error, ok: true }] },
    { ...parent, checks: [] },
    { ...parent, checks: [{ ...error, limit: 'timeout' }] },
    { ...parent, proof: null },
    { ...parent, fault: 'checker' },
    { ...parent, expired: true },
  ])
    assert.equal(decide(p), null)
  for (const field of ['source', 'target', 'panel'])
    assert.throws(() => decide({ ...parent, checks: [{ ...error, [field]: 'unbound' }] }))
})

test('rehearsal purchases 42 physical turns across two 36-call paths, charging common work to both', async () => {
  assert.deepEqual(await rehearse(), {
    writers: 42,
    closed: 42,
    checks: 66,
    peak: 3,
    providerCalls: 0,
  })
  assert.deepEqual(order(0), order(1).reverse())
})

test('identical actions stop before buying redundant turns and the journal cannot restart', async () => {
  const db = new BudgetLedger(':memory:')
  const tasks = fixtures(18).map((x) => x.task)
  const { env, counts } = synthetic('test')
  const audit = () => run(db, tasks, 'dry', 'test')
  try {
    const report = await run(db, tasks, 'dry', 'test', env)
    assert.equal(report.stop, 'no_switches')
    assert.equal(report.comparison.eligible, 18)
    assert.equal(report.comparison.changes, 0)
    assert.equal(counts.writers, 18)
    assert(!report.comparison.signal)
    assert.deepEqual(await audit(), report)
    await assert.rejects(run(db, tasks, 'dry', 'test', env), /Already started/)
    await assert.rejects(run(db, tasks, 'tampered', 'test'))
    await assert.rejects(run(db, [...tasks.slice(1), tasks[1]], 'dry', 'test'))
  } finally {
    db.close()
  }
})

test('charge late wins, bound prefix by both resources and never promote a sparse pilot', () => {
  const turn = (
    index: number,
    stage: RecordTurn['stage'],
    status: RecordTurn['status'],
    ms: number,
    elapsed: number,
  ): RecordTurn => ({
    index,
    stage,
    status,
    issue: null,
    elapsed,
    cost: { ...cost(), calls: 1, tokens: 100, activeMs: ms },
  })
  const first = [
    turn(0, 'probe', 'verified', 5, 5),
    turn(1, 'probe', 'rejected', 6, 6),
    turn(2, 'probe', 'rejected', 3, 8),
  ]
  const paths = {
    hybrid: [
      ...first,
      turn(1, 'hybrid', 'verified', 5, 15000),
      turn(2, 'shared', 'verified', 4, 30000),
    ],
    whole: [
      ...first,
      turn(1, 'whole', 'verified', 12, 22000),
      turn(2, 'shared', 'verified', 4, 30001),
    ],
  }
  const report = compare(paths, { hybrid: 30000, whole: 30001 }, 1, 1, 2, 'complete')
  assert.equal(report.arm.hybrid.verified, 3)
  assert.equal(report.arm.whole.verified, 3)
  assert.equal(report.arm.hybrid.byDeadline, 3)
  assert.equal(report.arm.whole.byDeadline, 2)
  assert.equal(report.joint.whole.used.calls, 3)
  assert.equal(report.joint.hybrid.used.activeMs, 24)
  assert.equal(report.shared, 3)
  assert(!report.signal && !report.enabled)
  assert.throws(() =>
    compare(
      { ...paths, hybrid: [...paths.hybrid, paths.hybrid[4]] },
      { hybrid: 0, whole: 0 },
      0,
      1,
      2,
      'complete',
    ),
  )
})
