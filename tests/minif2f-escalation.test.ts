import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { contestWorkerHash } from '../server/mathlib.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import { packet } from '../benchmarks/minif2f/cli.ts'
import { candidate } from '../benchmarks/minif2f/verify.ts'
import { type Environment } from '../benchmarks/minif2f/budget-study.ts'
import { standalone, select } from '../benchmarks/minif2f/escalation-panel.ts'
import { audit, conduct, experiment } from '../benchmarks/minif2f/escalation.ts'
import { costReview, prefixes } from '../benchmarks/minif2f/escalation-costs.ts'
import {
  chance,
  decision,
  exact,
  upper,
  design,
  describe,
  type Row,
} from '../benchmarks/minif2f/escalation-evidence.ts'
const file = (id: string, prop: string) =>
  'import Mathlib\n\nopen Filter Topology\n\n/-- challenge -/\ntheorem ' +
  id +
  ' ' +
  prop +
  ' :=\nsorry\n'
const tasks = Array.from({ length: 96 }, (_, i) => {
  const id = 'putnam_' + (1960 + Math.floor(i / 2)) + (i % 2 ? '_a5' : '_b2')
  return standalone(id, file(id, '(n : ℕ) : n ≤ n + ' + i))!
})
test('Putnam exam positions, namespace opens, sealed family and statement guards', () => {
  const t = tasks[1]
  const target = packet(t)
  assert('opens' in target)
  assert.deepEqual(target.opens, ['open Filter Topology'])
  assert(!JSON.stringify(packet(t)).includes('putnam'))
  assert(
    candidate(t, { kind: 'direct', proof: 'omega' }).includes('open Filter Topology\ndef PSGoal'),
  )
  assert.throws(() =>
    candidate({ ...t, opens: ['open X\naxiom bad : False'] }, { kind: 'direct', proof: 'skip' }),
  )
  const original = file(t.id, '(n : ℕ) : n = n')
  for (const raw of [
    original.replace('open Filter', 'set_option autoImplicit false\nopen Filter'),
    original.replace('sorry', 'by rfl'),
    original.replace('n = n', 'n = answer(n)'),
    original.replace(t.id, 'putnam_1900_a6'),
    original + '#check Nat',
  ]) {
    assert.equal(standalone(t.id, raw), undefined)
  }
  const other = standalone(tasks[0].id, file(tasks[0].id, ': True'))!
  assert.equal(select([t, other], [], 1).length, 2)
  assert.throws(() => select([t, other], [tasks[3]], 1))
  assert.throws(() => select([t, other], [tasks[0]], 1))
})
function rows(n: number, w: number, l: number): Row[] {
  return Array.from({ length: n }, (_, i) => ({
    target: String(i),
    band: i % 2 ? 'early' : 'late',
    probe: 'rejected',
    repairs: {
      escalate: i < w ? 'verified' : 'rejected',
      stay: i >= w && i < w + l ? 'verified' : 'rejected',
      relay: 'invalid',
    },
  }))
}
test('decision times, exact tails, practical upper bound and futility are fixed', () => {
  assert.equal(exact(0, 0), 1)
  assert.equal(exact(8, 1), 20 / 512)
  assert.equal(exact(1, 8), 20 / 512)
  assert.equal(exact(6, 0), 1 / 32)
  assert(Math.abs(upper(0, 40) - (1 - 0.025 ** (1 / 40))) < 1e-12)
  assert(Math.abs(upper(2, 96) - 0.073236830795) < 1e-10)
  assert.equal(upper(96, 96), 1)
  assert.equal(decision(rows(39, 20, 0)).test, null)
  assert.equal(decision(rows(40, 7, 0)).stop, null)
  assert.equal(decision(rows(40, 8, 0)).stop, 'boundary')
  assert.equal(decision(rows(40, 0, 0)).stop, 'small_ceiling')
  assert.equal(decision(rows(40, 0, 10)).stop, 'boundary')
  assert.equal(decision(rows(64, 2, 0)).stop, null)
  assert.equal(decision(rows(64, 1, 2)).stop, 'futility')
  assert(Math.abs(chance(0, 0) - 0.042120072943057) < 1e-12)
  assert.equal(decision(rows(96, 10, 7)).stop, 'complete')
  assert.equal(decision(rows(96, 8, 1)).stop, 'boundary')
  assert.equal(decision(rows(96, 8, 1)).test?.alpha, 0.04)
  assert.equal(
    Object.values(design.looks).reduce((a, b) => a + b),
    0.05,
  )
  assert.equal(describe(rows(40, 7, 2)).effort.cleanWins, 0)
  assert.throws(() => decision([...rows(3, 1, 1), ...rows(1, 0, 0)]))
})
function fake() {
  let n = 0,
    k = 0
  const log: { thread: string; text: string; effort: string }[] = []
  const io: Environment = {
    before: () => {},
    writer: async (effort) => {
      const thread = sha('t' + ++n)
      let count = 0
      const usage = (m: number) => ({
        inputTokens: 10 * m,
        outputTokens: 4 * m,
        cachedInputTokens: 5 * m,
        reasoningOutputTokens: (effort === 'medium' ? 1 : 3) * m,
        totalTokens: 14 * m,
      })
      return {
        close: () => {},
        ask: async (text) => {
          log.push({ thread, text, effort })
          const proof = effort === 'xhigh' ? 'omega' : 'skip'
          return {
            thread,
            turn: sha('k' + ++k),
            model: experiment.model,
            effort,
            response: JSON.stringify({ proof, note: 'technique' }),
            usage: usage(1),
            cumulative: usage(++count),
          }
        },
      }
    },
    check: async (t, proof) => {
      const source = sha(candidate(t, { kind: 'direct', proof })),
        target = t.statementHash,
        panel = 'panel'
      const log = "'candidate' does not depend on any axioms"
      if (proof === 'omega')
        return {
          ok: true,
          log,
          source,
          target,
          panel,
          receipt: {
            kind: 'miniF2F',
            source,
            worker: contestWorkerHash,
            pins: versions,
            audit: log,
          },
        }
      return { ok: false, log: 'actual diagnostic', source, target, panel }
    },
  }
  return { io, log }
}
test('one medium screen and three identically informed repairs, shared costs charged once', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io, log } = fake()
  const tip = await conduct(tasks, db, 'seal', 'panel', io)
  const events = db.events(experiment.campaign)
  const result = await audit(tasks, events, 'seal', 'panel')
  assert.equal(result.tip, tip)
  assert.equal(result.stop, 'boundary')
  assert.equal(result.all.escalate, 40)
  assert.equal(result.all.stay, 0)
  assert.equal(result.all.relay, 0)
  assert.equal(result.screen.calls, 40)
  assert.equal(result.physical.calls, 160)
  assert.equal(result.physical.tokens, 160 * 14)
  assert.equal(result.costs.stay.tokens, 80 * 14)
  assert.equal(result.costs.escalate.tokens, 80 * 14)
  assert.equal(result.repairReasoningRatio, 3)
  const review = costReview(result, events)
  assert.equal(review.prefixes.tokens.limit, 80 * 14)
  assert.equal(review.prefixes.tokens.escalate.solved, 40)
  assert.equal(review.prefixes.tokens.stay.solved, 0)
  assert.throws(() => costReview(result, events.slice(0, -1)))
  assert(result.robust)
  for (let i = 0; i < log.length; i += 4) {
    const [screen, ...repairs] = log.slice(i, i + 4)
    assert.equal(screen.effort, 'medium')
    assert.equal(new Set(repairs.map((x) => x.thread)).size, 3)
    assert.equal(new Set(repairs.map((x) => x.text)).size, 1)
    assert(
      repairs.every((x) => x.text.includes('actual diagnostic') && x.text.includes('technique')),
    )
    assert.equal(repairs.filter((x) => x.effort === 'xhigh').length, 1)
    assert.equal(repairs.find((x) => x.thread === screen.thread)?.effort, 'medium')
  }
  await assert.rejects(conduct(tasks, db, 'seal', 'panel', io))
  await assert.rejects(audit(tasks, events, 'wrong', 'panel'))
  await assert.rejects(audit(tasks, events.slice(0, -1), 'seal', 'panel'))
  const repair = events.find((e) => e.kind === 'reserve' && e.request.width === 3)
  assert(repair?.kind === 'reserve')
  repair.request.context.slots = []
  await assert.rejects(audit(tasks, events, 'seal', 'panel'))
})
test('direct wins, malformed replies and resource misses cannot trigger an expensive repair', async (t) => {
  for (const kind of ['direct', 'bad', 'expired']) {
    let now = 0
    const db = new BudgetLedger(':memory:', () => now)
    t.after(() => db.close())
    const { io, log } = fake()
    const base = io.writer
    io.writer = async (effort) => {
      const w = await base(effort)
      return {
        close: w.close,
        ask: async (text, ms) => ({
          ...(await w.ask(text, ms)),
          response: JSON.stringify({ proof: kind === 'bad' ? 'sorry' : 'omega', note: '' }),
        }),
      }
    }
    if (kind === 'expired')
      io.check = async () => {
        now += experiment.checkerMs
        throw Error('Worker timed out')
      }
    await conduct(tasks, db, 'seal', 'panel', io)
    const result = await audit(tasks, db.events(experiment.campaign), 'seal', 'panel')
    assert.equal(result.stop, 'low_yield')
    assert.equal(result.all.direct, kind === 'direct' ? 16 : 0)
    assert.equal(result.all.triggers, 0)
    assert.equal(log.length, 16)
    assert(log.every((x) => x.effort === 'medium'))
    assert.equal(result.looks.length, 0)
  }
})
test('fail closed on missing meter, invalid replay, holdout, duplicate, or lost time reserve', async (t) => {
  for (const kind of ['meter', 'replay', 'holdout', 'duplicate', 'reserve']) {
    let now = 0
    const db = new BudgetLedger(':memory:', () => now)
    t.after(() => db.close())
    const { io } = fake()
    const pool = [...tasks]
    if (kind === 'holdout') pool[2] = { ...pool[2], split: 'Test' }
    if (kind === 'duplicate') pool[2] = pool[0]
    if (kind === 'meter')
      io.writer = async () => {
        throw Error('unknown usage')
      }
    if (kind === 'reserve')
      io.progress = () => {
        now = 42000000
      }
    if (kind === 'replay') {
      const check = io.check
      let positive = 0
      io.check = async (t, p, ms) => {
        if (p === 'omega' && positive++ > 0) throw Error('checker')
        return check(t, p, ms)
      }
    }
    const run = conduct(pool, db, 'seal', 'panel', io)
    if (kind === 'reserve') {
      await run
      const r = await audit(pool, db.events(experiment.campaign), 'seal', 'panel')
      assert.equal(r.stop, 'reserve')
      assert.equal(r.all.n, 1)
      assert.equal(r.looks.length, 0)
    } else {
      await assert.rejects(run)
      const events = db.events(experiment.campaign)
      if (kind === 'holdout' || kind === 'duplicate') assert.equal(events.length, 0)
      else await assert.rejects(audit(pool, events, 'seal', 'panel'))
    }
  }
})
test('same-budget prefixes stop at the first unaffordable problem and keep all offers', () => {
  const sample = rows(3, 3, 0)
  const low = { tokens: 2, activeMs: 2 },
    expensive = { tokens: 5, activeMs: 2 }
  const slow = { tokens: 2, activeMs: 5 }
  const { tokens, activeMs } = prefixes(sample, [
    { stay: low, relay: low, escalate: low },
    { stay: low, relay: expensive, escalate: slow },
    { stay: low, relay: low, escalate: low },
  ])
  assert.equal(tokens.limit, 6)
  assert.equal(tokens.relay.reached, 1)
  assert.equal(tokens.escalate.solved, 3)
  assert.deepEqual(activeMs.escalate, { offered: 3, reached: 1, solved: 1, spent: 2 })
  assert.equal(activeMs.relay.reached, 3)
  assert.throws(() => prefixes(sample, []))
})
