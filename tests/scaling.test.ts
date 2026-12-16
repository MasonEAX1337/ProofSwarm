import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { formatSchema, model } from '../benchmarks/minif2f/threads.ts'
import { hash } from '../benchmarks/minif2f/panel.ts'
import { sha } from '../verifier/official/pins.ts'
import { allowance, scalingTargets, type Plan } from '../server/campaign/capability.ts'
import {
  schedule,
  executeBatch,
  batchId,
  readBatch,
  summarize,
  type Cell,
} from '../server/campaign/scaling.ts'
function cases(): Plan[] {
  return ['a6', 'b5', 'b5'].map((suffix, i) => {
    const id = 'putnam_190' + i + '_' + suffix
    const proposition = '∀ (n : ℕ), n + ' + i + ' = ' + i + ' + n'
    return {
      target: {
        id,
        statement: '(n : ℕ) : n + ' + i + ' = ' + i + ' + n',
        proposition,
        opens: [],
        split: 'Valid',
        tier: 'advanced',
        stratum: 'putnam',
        shape: String(i).repeat(24),
        family: id,
        line: 1,
        sourceHash: sha(id),
        statementHash: sha(proposition),
        induction: null,
      },
      environment: { revision: 'commit', image: 'image', cli: 'cli', model },
      policy: 'p',
      history: 'h',
      controls: sha('control' + i),
      caps: allowance('standard'),
    }
  })
}

test('select only three unresolved independent families, keep recovery and later repairs out', () => {
  const targets = cases().map((p) => p.target)
  const old = {
    ...targets[0],
    id: 'putnam_1903_b6',
    family: 'old',
    shape: 'x'.repeat(24),
    statementHash: sha('old'),
  }
  const pool = [old, ...targets]
  const rows = pool.map((t) => ({
    target: t.statementHash,
    probe: 'rejected',
    repairs: { relay: 'rejected', stay: 'rejected', escalate: 'rejected' },
  }))
  const pair = {
    phase: 5,
    target: targets[0].statementHash,
    family: sha(targets[0].family),
    results: { whole: { status: 'rejected' }, retrieval: { status: 'rejected' } },
  }
  const check = {
    target: pair.target,
    family: pair.family,
    baseline: { verified: false, limit: false },
    matched: null,
  }
  assert.deepEqual(scalingTargets([...pool].reverse(), rows, [pair], [check]), targets)
  assert.throws(() => scalingTargets(pool, rows.slice(0, 3), [pair], [check]))
  assert.throws(() =>
    scalingTargets(pool, rows, [pair, { ...pair, target: targets[2].statementHash }], [check]),
  )
  assert.throws(() =>
    scalingTargets(pool, rows, [pair], [check, { ...check, family: sha(targets[2].family) }]),
  )
  assert.throws(() =>
    scalingTargets(
      [...pool.slice(0, 3), { ...targets[2], shape: targets[1].shape }],
      rows,
      [pair],
      [check],
    ),
  )
})
test('three matched budgets per theorem, balanced order, no duplicate targets or pooled allowances', () => {
  const plans = cases()
  const s = schedule(plans)
  assert.deepEqual(s.limits, { tokens: 13500000, calls: 288, seconds: 129600 })
  assert.equal(new Set(s.lanes.flat().map((c) => c.id)).size, 9)
  for (const lane of s.lanes) {
    assert.equal(new Set(lane.map((c) => c.plan.target.id)).size, 1)
    assert.deepEqual(lane.map((c) => c.tier).sort(), ['extended', 'small', 'standard'])
    for (const c of lane) assert.deepEqual(c.plan.caps, allowance(c.tier))
  }
  for (const i of [0, 1, 2]) assert.equal(new Set(s.lanes.map((l) => l[i].tier)).size, 3)
  assert.throws(() => schedule([plans[0], plans[0], plans[2]]))
  assert.throws(() => schedule(plans.slice(0, 2)))
  assert.throws(() => schedule([plans[0], plans[1], { ...plans[2], controls: undefined }]))
  assert.throws(() => schedule([plans[0], plans[1], { ...plans[2], policy: 'other' }]))
})
function setup(mode = 'ok') {
  const db = new BudgetLedger(':memory:')
  const batch = schedule(cases())
  let active = 0,
    writers = 0,
    peak = 0,
    workers = 0,
    checks = 0,
    closes = 0,
    turns = 0
  const opened: string[] = []
  const prompts = new Map<string, string[]>()
  const run = () =>
    executeBatch(
      db,
      batch,
      (cell: Cell) => {
        const { id } = cell
        opened.push(id)
        const inputs: string[] = []
        prompts.set(id, inputs)
        return {
          async write(prompt: string, reset: boolean) {
            assert.equal(db.events(id).at(-1)?.kind, 'reserve')
            assert.equal(
              reset,
              inputs.length === 0 || (mode === 'scale' && cell.tier === 'extended'),
            )
            inputs.push(prompt)
            peak = Math.max(peak, ++active)
            const first = ++turns === 1
            await delay(first ? 1 : 5)
            active--
            if (mode === 'meter' && first) return { fault: 'no response' }
            const inputTokens =
              mode === 'overrun' && first
                ? 4000000
                : mode === 'scale' && cell.tier === 'extended' && inputs.length === 1
                  ? 460000
                  : 8000
            return {
              thread: mode === 'reuse' ? 'shared' : id + (reset ? inputs.length : 1),
              turn: id + '-' + inputs.length,
              effort: 'xhigh',
              model,
              schema: hash(formatSchema('tactics')),
              usage: {
                inputTokens,
                outputTokens: 2000,
                totalTokens: inputTokens + 2000,
                cachedInputTokens: 1000,
                reasoningOutputTokens: 600,
              },
              proof:
                inputs.length === 1
                  ? 'exact missing_' + sha(id).slice(0, 10)
                  : 'exact Nat.add_comm _ _',
            }
          },
          close() {
            closes++
          },
        }
      },
      {
        async check(code) {
          writers = Math.max(writers, ++workers)
          await delay(1)
          workers--
          const ok = code.includes('Nat.add_comm')
          return {
            worker: 'worker' + ++checks,
            ok,
            source: sha(code),
            log: ok ? 'accepted' : 'rejected',
            errors: ok ? 0 : 1,
          }
        },
        async diagnose() {
          writers = Math.max(writers, ++workers)
          await delay(1)
          workers--
          return {
            signatures: [],
            progress:
              mode === 'scale'
                ? { steps: 1, total: 2, facts: 1, reduced: 1, goals: 1, gap: null }
                : null,
          }
        },
      },
    )
  return {
    db,
    run,
    batch,
    opened,
    prompts,
    counts: () => ({ peak, writers, checks, closes, turns }),
  }
}
test('three active writers, one isolated verifier including probes, no cross-test feedback, exact reconstruction', async () => {
  const f = setup()
  const report = await f.run()
  assert.deepEqual(f.counts(), { peak: 3, writers: 1, checks: 27, closes: 9, turns: 18 })
  assert.deepEqual(readBatch(f.db), report)
  const summary = summarize(report)
  assert.equal(summary.status, 'complete')
  assert.equal(summary.calls, 18)
  assert.equal(summary.tokens, 180000)
  assert.equal(summary.reasoning, 10800)
  assert.equal(summary.runs.length, 9)
  for (const [id, inputs] of f.prompts) {
    assert.equal(inputs.length, 2)
    assert(!inputs[0].includes('missing_'))
    assert.deepEqual(inputs[1].match(/missing_\w+/g), ['missing_' + sha(id).slice(0, 10)])
  }
  await assert.rejects(f.run())
  assert.equal(f.counts().turns, 18)
  f.db.close()
})
test('flag whether added capacity was used, including a lower tier reserve that would have stopped search', async () => {
  const f = setup('scale')
  const report = summarize(await f.run())
  assert.deepEqual(
    report.runs.filter((r) => r.pastSmall).map((r) => r.tier),
    ['extended', 'extended', 'extended'],
  )
  assert(!report.runs.some((r) => r.pastStandard))
  f.db.close()
})
test('halt new work on unmetered, overrun or reused writer and keep the in-flight accounting', async () => {
  for (const mode of ['meter', 'overrun', 'reuse']) {
    const f = setup(mode)
    const summary = summarize(await f.run())
    assert.equal(summary.status, 'halted')
    assert.equal(f.opened.length, 3)
    assert.equal(f.counts().closes, 3)
    if (mode !== 'reuse') assert.equal(summary.calls, 3)
    if (mode === 'meter') assert.equal(summary.tokens, null)
    assert.deepEqual(summarize(readBatch(f.db)), summary)
    await assert.rejects(f.run())
    f.db.close()
  }
})
test('a changed schedule, previous binding or crash cannot give nine more attempts', async () => {
  const f = setup()
  f.batch.lanes[0][0].plan.caps.tokens++
  await assert.rejects(f.run())
  assert.equal(f.counts().turns, 0)
  const g = setup()
  g.db.record(batchId, batchId, { interrupted: true })
  await assert.rejects(g.run())
  assert.equal(g.counts().turns, 0)
  f.db.close()
  g.db.close()
})
