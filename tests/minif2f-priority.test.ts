import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as wait } from 'node:timers/promises'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { retainedBlock, three } from '../benchmarks/minif2f/priority-workers.ts'
import { observations, study, type Environment } from '../benchmarks/minif2f/budget-study.ts'
import { candidate } from '../benchmarks/minif2f/verify.ts'
import { standalone } from '../benchmarks/minif2f/escalation-panel.ts'
import { allocate, rules, stopAdaptive } from '../benchmarks/minif2f/adaptive.ts'
import { priorityStudy, queueStudy } from '../benchmarks/minif2f/priority-study.ts'
import { priority, comparison, stopping, choices } from '../benchmarks/minif2f/priority-evidence.ts'
import { contestWorkerHash } from '../server/mathlib.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import { schemaHash } from '../benchmarks/minif2f/submissions.ts'
import { ratedPrompt } from '../benchmarks/minif2f/difficulty-study.ts'
const tasks = Array.from({ length: 57 }, (_, i) => {
  const id = 'putnam_' + (1950 + i) + '_a1'
  return standalone(
    id,
    'import Mathlib\n\n/-- fixture -/\ntheorem ' + id + ' (n : ℕ) : n ≤ n + ' + i + ' :=\nsorry\n',
  )!
})
function fixture(varied: boolean | ((i: number) => boolean) = false, unit = 1) {
  let opened = 0,
    closed = 0,
    busy = 0,
    peak = 0,
    lean = 0,
    maxLean = 0
  const io: Environment = {
    before() {},
    writer: async (effort, format) => {
      assert(format === 'rated' && effort === 'medium')
      const i = opened
      const thread = sha('id' + ++opened)
      let n = 0
      const meter = (k: number) => ({
        inputTokens: 9 * k,
        outputTokens: k,
        cachedInputTokens: 0,
        reasoningOutputTokens: 0,
        totalTokens: k * 10,
      })
      return {
        close() {
          closed++
        },
        ask: async () => {
          peak = Math.max(peak, ++busy)
          await wait()
          busy--
          n++
          return {
            model: study.model,
            thread,
            turn: sha(thread + n),
            effort,
            schema: schemaHash(format),
            usage: meter(unit),
            cumulative: meter(unit * n),
            response: JSON.stringify({
              proof: n === 1 ? 'simp' : 'rfl',
              note: '',
              route: (typeof varied === 'function' ? varied(i) : varied && i % 6 >= 3)
                ? 'complete'
                : 'partial',
            }),
          }
        },
      }
    },
    check: async (t, proof) => {
      maxLean = Math.max(maxLean, ++lean)
      await wait()
      lean--
      return {
        ok: false,
        log: 'rejected',
        target: t.statementHash,
        panel: 'panel',
        source: sha(candidate(t, { kind: 'direct', proof })),
      }
    },
  }
  return { io, stats: () => ({ opened, closed, peak, maxLean }) }
}
const slot = (i: number, stay = false) => ({
  role: stay ? ('stay' as const) : ('probe' as const),
  format: 'rated' as const,
  effort: 'medium' as const,
  text: ratedPrompt(tasks[i]),
})
function request(i: number, at = 0) {
  const caps = { calls: 2, tokens: 60000, seconds: 3000 }
  return {
    run: tasks[i].statementHash,
    campaign: 'job' + i,
    scope: 'scope',
    caps,
    runCaps: caps,
    width: 1,
    minSeconds: 500,
    at,
    perCallTokens: 30000,
    context: {},
  }
}
test('one checker interruption cannot discard sibling repairs or their original conversations', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io, stats } = fixture()
  const obs = observations('panel', true)
  await retainedBlock(
    db,
    {
      ...io,
      check: async (task, p, m) => {
        if (task === tasks[0] && p === 'rfl') throw Error('checker failure')
        return io.check(task, p, m)
      },
    },
    'panel',
    async (execute) => {
      const order = [0, 1, 2, 3, 4, 5]
      const first = await three(
        order,
        async (i) => obs(slot(i), tasks[i], await execute(tasks[i], slot(i), request(i))).e,
      )
      const second = await three(order, async (i) => {
        const s = slot(i, true)
        const b = await execute(tasks[i], s, request(i, 1))
        if (!i) {
          const orig = structuredClone(b)
          assert.throws(() => observations('panel')(s, tasks[i], b, first[i]))
          orig.evidence.checkerUnknown!.source = sha('wrong')
          assert.throws(() => observations('panel', true)(s, tasks[i], orig, first[i]))
        }
        return obs(s, tasks[i], b, first[i]).item.status
      })
      assert.deepEqual(second, ['checker_unknown', ...Array(5).fill('rejected')])
      assert.equal(stats().closed, 0)
      for (const i of order)
        assert.deepEqual(
          db.events('job' + i).map((e) => e.kind),
          ['reserve', 'settle', 'reserve', 'settle'],
        )
    },
  )
  assert.deepEqual(stats(), { opened: 6, closed: 6, peak: 3, maxLean: 1 })
})
test('a failed success replay, assertion or missing usage still stops and settles', async (t) => {
  for (const failure of ['replay', 'assertion', 'meter']) {
    const db = new BudgetLedger(':memory:')
    t.after(() => db.close())
    const { io, stats } = fixture()
    let n = 0
    await assert.rejects(
      retainedBlock(
        db,
        {
          ...io,
          writer:
            failure === 'meter'
              ? async () => {
                  throw Error('no meter')
                }
              : io.writer,
          check: async (...args) => {
            if (failure === 'assertion') assert.fail()
            if (n++) throw Error('failed replay')
            return { ...(await io.check(...args)), ok: true }
          },
        },
        'panel',
        (execute) => execute(tasks[0], slot(0), request(0)),
      ),
      /Stopped after settlement/,
    )
    assert.equal(stats().opened, stats().closed)
    const e = db.events('job0').at(-1)
    assert(e?.kind === 'settle' && !e.charges[0].evidence?.checkerUnknown)
    assert.equal(
      e.halt ?? e.charges[0].evidence?.fault,
      failure === 'replay' ? 'replay' : failure === 'meter' ? 'unknown_usage' : 'checker',
    )
  }
})
test('stop pulling work and drain already admitted lanes after a hard failure', async () => {
  const started: number[] = [],
    done: number[] = []
  await assert.rejects(
    three([1, 2, 3, 4, 5], async (x) => {
      started.push(x)
      if (x === 1) throw Error('stop')
      await wait()
      done.push(x)
    }),
    /stop/,
  )
  assert.deepEqual(started, [1, 2, 3])
  assert.deepEqual(done, [2, 3])
})
const sample = tasks.slice(0, 54)
function successful(unit = 1) {
  const { io, stats } = fixture(true, unit)
  const check: Environment['check'] = async (t, p, m) => {
    const v = await io.check(t, p, m)
    const i = sample.indexOf(t)
    if (p !== 'rfl' || i % 6 !== 3 || i >= 48) return v
    const log = "'candidate' does not depend on any axioms"
    return {
      ...v,
      ok: true,
      log,
      receipt: {
        kind: 'miniF2F',
        source: v.source,
        worker: contestWorkerHash,
        pins: versions,
        audit: log,
      },
    }
  }
  return { io: { ...io, check }, stats }
}
test('one real charge per shared turn, frozen choices before repairs and equal caps across nine blocks', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io, stats } = successful()
  const run = (env?: Environment) => priorityStudy(sample, db, 'study', 'panel', env)
  const r = await run(io)
  assert.deepEqual(r, await run())
  assert.deepEqual(stats(), { opened: 54, closed: 54, peak: 3, maxLean: 1 })
  const c = r.comparison
  assert.equal(r.stop, 'complete')
  assert.equal(r.physical.calls, 108)
  for (const path of Object.values(c.policies)) assert.equal(path.cost.calls, 81)
  assert.equal(c.policies.priority.solved, 8)
  assert.equal(c.policies.fifo.solved, 0)
  assert.deepEqual(c.policies.fifo, c.policies.cheap)
  assert.equal(c.uniformAtLeastPriority, 1 / 256)
  assert.equal(c.uniformExpected, 4)
  assert.equal(c.paired.gate, 'passed')
  assert.equal(c.enabled, false)
  assert.equal(c.changedFIFO, 27)
  const b = r.blocks[0]
  assert.deepEqual(b.picks.priority, [3, 4, 5])
  assert.deepEqual(b.picks.fifo, [0, 1, 2])
  const offers = structuredClone(b.rows)
  offers[2].first.cost.tokens = 1
  offers[0].first.status = 'invalid'
  offers[3].first.status = 'verified'
  assert.deepEqual(choices(offers).cheap, [2, 1, 4])
  assert.deepEqual(choices(offers).priority, [4, 5, 1])
  // The success rate can disappear once we match realized compute as well.
  const costly = structuredClone(r.blocks)
  costly[0].rows[3].second!.cost.tokens = 5000
  const sensitivity = comparison(costly)
  assert.equal(sensitivity.common.joint.priority.solved, 0)
  assert.equal(sensitivity.worthReplicating, false)
  const reversed = r.blocks.map((b) => ({
    ...b,
    picks: { ...b.picks, priority: b.picks.fifo, fifo: b.picks.priority },
  }))
  assert.equal(stopping(reversed.slice(0, 8)), 'unreachable')
  await assert.rejects(run(io), /Already started/)
  await assert.rejects(priorityStudy(sample, db, 'other', 'panel'))
  db.record('extra', 'unexpected', {})
  await assert.rejects(run())
})
test('unavailable first checks buy no repair and repeated checker faults stop at a drained boundary', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io, stats } = fixture()
  const run = (env?: Environment) => priorityStudy(sample, db, 'study', 'panel', env)
  const r = await run({
    ...io,
    check: async (task, p, m) => {
      if (sample.indexOf(task) < 2) throw Error('worker unavailable')
      return io.check(task, p, m)
    },
  })
  assert.deepEqual(await run(), r)
  assert.equal(r.stop, 'checker_faults')
  assert.equal(r.physical.calls, 10)
  assert.equal(r.comparison.unknown, 2)
  assert.equal(r.comparison.uniformAtLeastPriority, null)
  assert.equal(r.comparison.worthReplicating, false)
  assert.equal(r.blocks[0].rows[0].second, null)
  assert.equal(stats().closed, 6)
})
test('charge the common probes and reserve the whole next block or stop before issuing a call', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io, stats } = successful(3000)
  const run = (env?: Environment) => priorityStudy(sample, db, 'study', 'panel', env)
  const r = await run(io)
  assert.deepEqual(r, await run())
  assert.equal(r.stop, 'reserve')
  assert.equal(r.physical.tokens, 1800000)
  assert.equal(r.comparison.policies.priority.cost.tokens, 1350000)
  assert.equal(stats().opened, 30)
  assert.equal(r.comparison.paired.gate, 'inconclusive')
  assert.equal(r.comparison.uniformAtLeastPriority, null)
  assert(r.physical.tokens < priority.caps.tokens)
})

const independent = Array.from({ length: 270 }, (_, i) => ({
  ...tasks[i % 54],
  stratum: 'proofnet' as const,
  family: 'proofnet_Book_' + i,
  statementHash: sha('t' + i),
}))
function portfolioFixture(unit = 1) {
  const { io, stats } = fixture((i) => i % 18 >= 6 && i % 18 < 10, unit)
  const check: Environment['check'] = async (t, p, m) => {
    const v = await io.check(t, p, m)
    const i = independent.findIndex((x) => x === t),
      k = i % 18
    const win = ((k === 6 || k === 9) && p === 'rfl') || (k === 12 && i < 18 * 12)
    if (!win) return v
    const log = "'candidate' does not depend on any axioms"
    return {
      ...v,
      ok: true,
      log,
      receipt: {
        kind: 'miniF2F',
        source: v.source,
        worker: contestWorkerHash,
        pins: versions,
        audit: log,
      },
    }
  }
  return { io: { ...io, check }, stats }
}
test('transfer spare slots to a later repair queue and precommit all fresh offers at equal budgets', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io, stats } = portfolioFixture()
  const run = (env?: Environment) => queueStudy(independent, db, 'scope', 'panel', rules, env)
  const result = await run(io)
  assert.deepEqual(await run(), result)
  assert.equal(result.stop, 'complete')
  const { blocks, comparison: c } = result
  assert.equal(blocks.length, 45)
  assert.equal(result.physical.calls, 450)
  assert.deepEqual(stats(), { opened: 270, closed: 270, peak: 3, maxLean: 1 })
  assert.deepEqual(blocks[0].picks.repairs.flex, [])
  assert.deepEqual(blocks[1].picks.repairs.flex, [6, 7, 8, 9])
  assert.deepEqual(blocks[1].picks.extra?.flex, [12, 13])
  assert.deepEqual(blocks[1].picks.extra?.fixed, [])
  assert.deepEqual(blocks[1].picks.extra?.screen, [12, 13, 14])
  assert.deepEqual(blocks[2].picks.dispatch, [])
  for (const v of Object.values(c.totals)) assert.equal(v.cost.calls, 270)
  assert.equal(c.totals.flex.solved, 42)
  assert.equal(c.totals.fixed.solved, 15)
  assert.equal(c.totals.screen.solved, 27)
  assert.equal(c.totals.fresh.solved, 12)
  assert.equal(c.signTail, 1 / 32768)
  assert.equal(c.enabled, false)
  const changed = structuredClone(blocks[2].rows)
  for (const r of changed) r.first.status = 'rejected'
  assert.deepEqual(
    allocate(
      changed,
      blocks.slice(0, 2).map((b) => b.picks),
    ),
    blocks[2].picks,
  )
  const reversed = blocks.map((b) => structuredClone(b))
  for (const b of reversed) {
    const p = b.picks
    ;[p.repairs.flex, p.repairs.fixed] = [p.repairs.fixed, p.repairs.flex]
    if (p.extra) [p.extra.flex, p.extra.fixed] = [p.extra.fixed, p.extra.flex]
  }
  assert.equal(stopAdaptive(reversed.slice(0, 15)), 'direction_unreachable')
  assert.equal(stopAdaptive(blocks.slice(0, 15)), null)
})
test('flex cannot borrow against future portfolios or spin up a replacement after reserve exhaustion', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const run = (env?: Environment) => queueStudy(independent, db, 'scope', 'panel', rules, env)
  const result = await run(portfolioFixture(3000).io)
  assert.equal(result.stop, 'reserve')
  assert.equal(result.physical.tokens, 6300000)
  assert.equal(result.comparison.portfolios, 7)
  assert.equal(result.comparison.signTail, null)
  assert.deepEqual(await run(), result)
  const a = structuredClone(result.blocks[0].rows)
  for (const r of a) r.first.route = 'complete'
  const first = allocate(a, [])
  assert.equal(first.repairs.flex.length, 6)
  const second = allocate(result.blocks[1].rows, [first])
  assert.deepEqual(second.repairs.flex, [])
  assert.deepEqual(second.extra?.flex, [])
})
