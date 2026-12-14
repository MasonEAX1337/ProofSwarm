import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as wait } from 'node:timers/promises'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { retainedBlock, three } from '../benchmarks/minif2f/priority-workers.ts'
import { observations, study, type Environment } from '../benchmarks/minif2f/budget-study.ts'
import { candidate } from '../benchmarks/minif2f/verify.ts'
import { standalone } from '../benchmarks/minif2f/escalation-panel.ts'
import { sha } from '../verifier/official/pins.ts'
import { schemaHash } from '../benchmarks/minif2f/submissions.ts'
import { ratedPrompt } from '../benchmarks/minif2f/difficulty-study.ts'
const tasks = Array.from({ length: 57 }, (_, i) => {
  const id = 'putnam_' + (1950 + i) + '_a1'
  return standalone(
    id,
    'import Mathlib\n\n/-- fixture -/\ntheorem ' + id + ' (n : ℕ) : n ≤ n + ' + i + ' :=\nsorry\n',
  )!
})
function fixture() {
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
            usage: meter(1),
            cumulative: meter(n),
            response: JSON.stringify({
              proof: n === 1 ? 'simp' : 'rfl',
              note: '',
              route: 'partial',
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
