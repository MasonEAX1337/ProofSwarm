import assert from 'node:assert/strict'
import { test } from 'node:test'
import { instrument, parseStates, type State } from '../benchmarks/minif2f/progress-probe.ts'
import { compareProgress, pick, type Measurement } from '../benchmarks/minif2f/progress-choice.ts'
import { allocate, type Batch } from '../benchmarks/minif2f/adaptive.ts'
import type { Attempt } from '../benchmarks/minif2f/difficulty-evidence.ts'
import type { Task } from '../benchmarks/minif2f/panel.ts'
import { cost } from '../benchmarks/minif2f/budget-study.ts'

const simple: State = { goals: 1, steps: 3, total: 4, facts: 0, reduced: 0, gap: null }
const fact = { ...simple, facts: 1 }
const reduced = { ...simple, reduced: 1 }
const gap = { ...simple, steps: 0, gap: 'P' }
test('the progress worker cannot replace a candidate or treat its output as a solution', () => {
  const task = {
    opens: [],
    split: 'Valid',
    stratum: 'proofnet',
    proposition: 'True',
    statement: ': True',
  } as unknown as Task
  const code = instrument(task, 'trivial\nfail')
  assert(!code.includes('theorem candidate'))
  assert(code.includes('example : True := by\n  ps_progress\n    trivial\n    fail'))
  assert.throws(() => instrument({ ...task, split: 'Test' }, 'trivial'))
  for (const t of ['sorry', 'ps_progress fail', 'skip\n#check True'])
    assert.throws(() => instrument(task, t))
  const line = code.split('\n').indexOf('  ps_progress') + 1
  const message = (n: number, data = 'PS_PROGRESS ' + JSON.stringify(simple)) =>
    JSON.stringify({
      fileName: 'Helper.lean',
      severity: 'error',
      pos: { line: n, column: 2 },
      data,
    })
  const out = message(line)
  assert.deepEqual(parseStates(code, { code: 1, out }), [simple])
  assert.deepEqual(parseStates(code, { code: 1, out: message(line + 1, 'unexpected token') }), [
    null,
  ])
  assert.throws(() => parseStates(code, { code: 0, out }))
  for (const text of [
    'bad',
    out + '\n' + out,
    message(1, 'bad prelude'),
    message(line, 'maximum recursion depth'),
    message(line + 1),
    message(line, 'PS_PROGRESS {}'),
  ])
    assert.throws(() => parseStates(code, { code: 1, out: text }))
})
test('isolate one residual goal, prefer a checked conditional suffix, reject unavailable information', () => {
  const offers = [fact, reduced, gap, { ...fact, goals: 2 }, simple, null].map((state, index) => ({
    index,
    state,
  }))
  assert.deepEqual(pick('progress', offers, 3), [2, 1, 0])
  assert.deepEqual(pick('progress', offers, 1), [2])
  assert.deepEqual(pick('activity', offers, 6), [0, 1, 3, 4])
  assert.deepEqual(pick('progress', offers, 0), [])
  assert.throws(() => pick('progress', offers, 7))
  assert.throws(() => pick('progress', [offers[0], offers[0]], 1))
  for (const bad of [
    { ...gap, goals: 2 },
    { ...gap, goals: 0 },
    { ...simple, steps: 5 },
    { ...simple, repaired: true },
  ]) {
    assert.throws(() => pick('progress', [{ index: 0, state: bad }], 1))
  }
})
function fixture() {
  const blocks: Batch[] = []
  const measures = new Map<number, Measurement>()
  const attempt = (wins: boolean): Attempt => ({
    status: wins ? 'verified' : 'rejected',
    route: 'complete',
    issue: null,
    lines: 1,
    cost: { ...cost(), calls: 1, activeMs: 100, tokens: 100 },
  })
  const transfer = []
  for (let b = 0; b < 12; b++) {
    const fresh = b % 3 === 2
    const rows = Array.from({ length: 6 }, (_, k) => {
      const index = b * 6 + k
      if (!fresh) measures.set(index, { ms: 1, state: k === 5 ? gap : simple })
      return {
        index,
        family: 'family-' + index,
        target: 'target-' + index,
        band: 'book',
        first: attempt(fresh && k === 0),
        second: fresh ? null : attempt(k === 5),
      }
    })
    if (fresh) transfer.push({ repairs: [[], []], extra: rows.map((x) => x.index) })
    blocks.push({
      rows,
      picks: allocate(
        rows,
        blocks.map((x) => x.picks),
      ),
    })
  }
  return { blocks, measures, transfer }
}
test('all paths spend 72 calls, only instrumented paths pay for measuring and gates can pass', () => {
  const { blocks, measures, transfer } = fixture()
  const r = compareProgress(blocks, measures, transfer)
  assert.equal(r.warrantsTrial, true)
  assert(!r.enabled && !r.providerCalls && r.probability === null)
  assert.equal(r.totals.progress.solved, 12)
  assert.equal(r.totals.fresh.solved, 4)
  assert.equal(r.totals.activity.solved, 0)
  for (const [key, t] of Object.entries(r.totals)) {
    const ms = key === 'progress' || key === 'activity' ? 48 : 0
    assert.deepEqual(
      [t.cost.calls, t.cost.tokens, t.cost.activeMs, t.cost.checkerMs],
      [72, 7200, 7200 + ms, ms],
    )
  }
  assert.deepEqual(r.detail[0].plan.progress, { repairs: [[5], [11]], extra: [12, 13, 14, 15] })
  assert.equal(r.joint.totals.progress.cost.calls, 71)
  assert.equal(r.free.joint.totals.progress.cost.calls, 72)
  for (const m of measures.values()) m.ms = 1500
  const costly = compareProgress(blocks, measures, transfer)
  assert(costly.passed.gain && !costly.passed.joint && !costly.warrantsTrial)
})
test('future results cannot change earlier decisions and failed interventions can close the trial', () => {
  const { blocks, measures, transfer } = fixture()
  const r = compareProgress(blocks, measures, transfer)
  for (const b of blocks)
    for (const x of b.rows) {
      if (x.second) x.second.status = 'rejected'
      else x.first.status = 'verified'
    }
  const worse = compareProgress(blocks, measures, transfer)
  assert.deepEqual(
    r.detail.map((d) => d.plan),
    worse.detail.map((d) => d.plan),
  )
  assert(!worse.warrantsTrial)
  measures.set(9, { ms: 1, state: fact })
  const changed = compareProgress(blocks, measures, transfer)
  assert.deepEqual(changed.detail[0].plan.progress.repairs, [[5], [11, 9]])
})
test('unsupported states abstain but still cost time, absent records and repeated families fail', () => {
  const { blocks, measures, transfer } = fixture()
  for (const m of measures.values()) m.state = null
  const r = compareProgress(blocks, measures, transfer)
  assert.equal(r.comparison.coverage, 0)
  assert(!r.warrantsTrial && r.totals.progress.repairs === 0 && r.ms === 48)
  measures.delete(0)
  assert.throws(() => compareProgress(blocks, measures, transfer))
  measures.set(0, { ms: 1, state: gap })
  blocks[0].rows[0].family = blocks[5].rows[1].family
  assert.throws(() => compareProgress(blocks, measures, transfer))
})
