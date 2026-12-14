import assert from 'node:assert/strict'
import { test } from 'node:test'
import { repairCurve } from '../benchmarks/minif2f/difficulty-priority.ts'
import { repairPriority } from '../server/forecast/difficulty.ts'
import { setImmediate as defer } from 'node:timers/promises'
import {
  runParallel,
  auditParallel,
  checkpoint,
} from '../benchmarks/minif2f/difficulty-parallel.ts'
import { difficulty, reviewStops, type Route } from '../server/forecast/difficulty.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { sha } from '../verifier/official/pins.ts'
import {
  candidate,
  declarationTimeout,
  boundedInspection,
  DeclarationLimit,
} from '../benchmarks/minif2f/verify.ts'
import { boundary } from '../benchmarks/minif2f/difficulty-recovery.ts'
import { standalone } from '../benchmarks/minif2f/escalation-panel.ts'
import { formatSchema, SessionFault } from '../benchmarks/minif2f/threads.ts'
import { cost, parseRated, type Environment } from '../benchmarks/minif2f/budget-study.ts'
import { schemaHash } from '../benchmarks/minif2f/submissions.ts'
import { auditScreen, runScreen, protocol } from '../benchmarks/minif2f/difficulty-study.ts'
import {
  decide,
  predict,
  planningChance,
  ranking,
  stratifiedTail,
  policy,
  report,
  safety,
  type Attempt,
  type Family,
} from '../benchmarks/minif2f/difficulty-evidence.ts'

const tasks = Array.from({ length: 97 }, (_, i) => {
  const id = 'putnam_' + (1950 + Math.floor(i / 5)) + '_a' + ((i % 5) + 2)
  return standalone(
    id,
    'import Mathlib\n\n/-- fixture -/\ntheorem ' + id + ' (n : ℕ) : n ≤ n + ' + i + ' :=\nsorry\n',
  )!
})
const make = (
  route: Route | null,
  status: Attempt['status'] = 'rejected',
  lines = 25,
): Attempt => ({
  route,
  status,
  issue: status === 'invalid' ? 'empty' : null,
  lines: status === 'invalid' ? null : lines,
  cost: { ...cost(), calls: 1, tokens: 20000, activeMs: 120000 },
})
function sample(n: number, stops: number) {
  return Array.from({ length: n }, (_, i): Family => {
    const first = make(i < stops ? 'partial' : 'complete')
    const second = make('none')
    return {
      target: 't' + i,
      family: 'f' + i,
      band: i % 5 < 2 ? 'early' : 'late',
      first,
      second,
      pair: {
        decision: predict(first, second),
        medium: make(null),
        xhigh: make(null, i === stops ? 'verified' : 'rejected'),
        control: i < 40 ? make(null, i < stops ? 'invalid' : 'verified') : null,
      },
    }
  })
}

test('the additional signal cannot weaken the existing submission contract', () => {
  const v = { proof: 'simp', note: 'simplify', route: 'partial' }
  const parse = (change: object) => parseRated(JSON.stringify({ ...v, ...change }))
  assert.deepEqual(parse({}), { ok: true, tactic: 'simp', notes: 'simplify', route: 'partial' })
  for (const change of [
    { route: undefined },
    { route: 'likely' },
    { future: true },
    { note: 'x'.repeat(1001) },
    { proof: '' },
    { proof: 'skip' },
    { proof: 'sorry' },
    { proof: 'exact?' },
    { proof: 'simp\n'.repeat(101) },
  ]) {
    const r = parse(change)
    assert(!r.ok && !('route' in r) && !('tactic' in r))
  }
  assert.deepEqual(parseRated('{'), { ok: false, reason: 'json' })
  assert(!formatSchema('attempt').required.includes('route'))
  assert(formatSchema('rated').required.includes('route'))
})
test('shadow decisions use only two scored rejection packets, including threshold edges', () => {
  const a = { status: 'rejected', route: 'partial', lines: 20 } as const
  assert.deepEqual(difficulty(a, a), {
    mode: 'shadow',
    action: 'review',
    probability: null,
    wouldDefer: true,
    short: true,
  })
  assert(!difficulty({ ...a, lines: 21 }, a).short)
  assert(!difficulty(a, { ...a, route: 'complete' }).wouldDefer)
  for (const extra of [
    { status: 'invalid' },
    { status: 'verified' },
    { route: null },
    { future: true },
    { lines: 0 },
    { lines: 101 },
  ]) {
    assert.throws(() => difficulty(Object.assign({}, a, extra), a))
  }
})
test('exact one-sided ranking conditions on exam bands and freezes the first forty', () => {
  const g = { n: 4, complete: 2, recovered: 2, completeRecovered: 2 }
  assert(Math.abs(stratifiedTail([g, g]) - 1 / 36) < 1e-12)
  assert.equal(
    stratifiedTail([
      { ...g, complete: 4 },
      { ...g, complete: 0, completeRecovered: 0 },
    ]),
    1,
  )
  assert.throws(() => stratifiedTail([{ ...g, completeRecovered: 3 }]))
  const rows = sample(60, 25)
  for (const row of rows.slice(25)) row.pair!.xhigh = make(null, 'verified')
  assert.equal(ranking(rows.slice(0, 39)).p, null)
  const fixed = ranking(rows.slice(0, 40))
  assert(fixed.signal && fixed.gap === 1)
  assert.deepEqual(ranking(rows), fixed)
  for (const r of rows) r.pair!.xhigh = make(null)
  rows[39].second = make('complete', 'verified')
  rows[39].pair = null
  assert.equal(ranking(rows).all.recovered, 1)
  assert(!ranking(rows).signal)
})
test('control costs include failed checks and never confer wins, even on the last affordable family', () => {
  const rows = sample(40, 20)
  const r = report(rows, 'reserve')
  assert.equal(r.physical.calls, 200)
  assert.equal(r.comparison.medium.solved, 0)
  assert.equal(r.comparison.always.solved, 1)
  assert.equal(r.comparison.rated.calls, 100)
  assert.equal(r.comparison.blank.calls, 140)
  assert.equal(r.comparison.blank.solved, 1)
  assert.equal(r.screens.blank.savedTokens, -400000)
  assert.equal(r.comparison.stop.tokensPrefix.reached, 25)
  assert.equal(r.comparison.stop.timePrefix.reached, 22)
  assert.equal(r.comparison.rated.tokensPrefix.reached, 23)
  assert.equal(r.comparison.always.timePrefix.reached, 15)
  assert.throws(() => policy(sample(41, 0), 'blank'))
})
test('censoring, harms, duplicates and small samples fail closed, even with favorable costs', () => {
  const data = sample(60, 59)
  const safe = safety(data, 'rated')
  assert(safe.upper95! <= 0.05 && safe.gate === 'passed' && !safe.enabled)
  assert(safety(sample(59, 58), 'rated').upper95! > 0.05)
  assert.throws(() => safety([...data, data[0]], 'rated'))
  assert.equal(reviewStops([]).risk, null)
  assert.equal(decide(data), 'safety_sample')
  data[0].pair!.medium = make(null, 'verified')
  assert.equal(safety(data, 'rated').gate, 'failed')
  assert.equal(decide(data), 'lost_proof')
  data[0].pair!.medium = make(null, 'expired')
  assert.equal(decide(data), 'incomplete')
  data[0].pair!.xhigh = make(null, 'output_limit')
  const unknown = safety(data, 'rated')
  assert.equal(unknown.incomplete, 1)
  assert.equal(unknown.observedStops, 58)
  assert.equal(unknown.upper95, null)
  data[0].pair!.xhigh = make(null, 'verified')
  assert.equal(safety(data, 'rated').missed, 1)
  assert.equal(decide(data), 'lost_proof')
  assert.equal(decide(sample(40, 40)), 'no_retained_win')
  assert.equal(decide(sample(40, 3)), 'insufficient_support')
  assert.equal(decide(sample(40, 30)), null)
  assert.equal(decide(sample(80, 30)), 'insufficient_support')
  assert.equal(planningChance(40, 1), 0)
  const few = sample(16, 0)
  for (const row of few.slice(2)) {
    row.first = make('complete', 'verified')
    row.second = null
    row.pair = null
  }
  assert.equal(decide(few), 'low_yield')
})
function synthetic(failAt = 0) {
  let workers = 0,
    closed = 0,
    turn = 0
  const sent: { thread: string; text: string; format: string }[] = []
  const io: Environment = {
    before: () => {},
    writer: async (effort, format) => {
      assert(format)
      const thread = sha('thread' + ++workers)
      let n = 0
      const u = (k: number) => ({
        inputTokens: 10 * k,
        cachedInputTokens: 2 * k,
        outputTokens: 4 * k,
        reasoningOutputTokens: k,
        totalTokens: 14 * k,
      })
      return {
        close: () => {
          closed++
        },
        ask: async (text) => {
          sent.push({ thread, text, format })
          if (++turn === failAt) throw new SessionFault('turn-integrity', u(1), 'provider_event')
          const proof = n ? 'rfl' : 'simp'
          return {
            thread,
            turn: sha('turn' + turn),
            model: protocol.model,
            effort,
            schema: schemaHash(format),
            response: JSON.stringify({
              proof,
              note: 'note',
              ...(format === 'rated' ? { route: 'partial' } : {}),
            }),
            usage: u(1),
            cumulative: u(++n),
          }
        },
      }
    },
    check: async (t, proof) => ({
      ok: false,
      log: proof === 'simp' ? 'first log' : 'second log',
      source: sha(candidate(t, { kind: 'direct', proof })),
      target: t.statementHash,
      panel: 'panel',
    }),
  }
  return { io, sent, check: () => assert.equal(workers, closed) }
}
test('journal commits decisions before shadow labels and all branches see the intended inputs', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io, sent, check } = synthetic()
  const tip = await runScreen(tasks, db, 'seal', 'panel', io)
  check()
  const events = db.events(protocol.campaign)
  const result = await auditScreen(tasks, events, 'seal', 'panel')
  assert.equal(tip, result.tip)
  assert.equal(result.physical.calls, 200)
  assert.equal(result.stop, 'no_retained_win')
  assert.equal(result.paired, 40)
  assert.equal(result.enabled, false)
  const [a, b, c, d, e] = sent
  assert(a.thread === b.thread && new Set([a, c, d, e].map((x) => x.thread)).size === 4)
  assert.deepEqual(
    sent.slice(0, 5).map((x) => x.format),
    ['rated', 'rated', 'original', 'attempt', 'attempt'],
  )
  assert.match(b.text, /first log/)
  assert.doesNotMatch(c.text, /first log|second log|route field/)
  assert.equal(d.text, e.text)
  assert.match(d.text, /first log/)
  assert.doesNotMatch(d.text, /second log|route field/)
  assert.deepEqual(
    events.slice(1, 11).map((e) => e.kind),
    [
      'reserve',
      'settle',
      'reserve',
      'settle',
      'decision',
      'reserve',
      'settle',
      'decision',
      'reserve',
      'settle',
    ],
  )
  await assert.rejects(runScreen(tasks, db, 'seal', 'panel', io), /Single use/)
  await assert.rejects(auditScreen(tasks, events.slice(0, -1), 'seal', 'panel'))
  const damage = [
    (a: any) => (a[5].detail.decision.wouldDefer = false),
    (a: any) => (a[8].detail.blank = true),
    (a: any) => (a[2].charges[0].evidence.route = 'bogus'),
    (a: any) => (a[4].charges[0].evidence.turn.thread = sha('elsewhere')),
    (a: any) => (a[7].charges[0].evidence.route = 'none'),
    (a: any) => (a[7].charges[0].evidence.proof = 'sorry'),
    (a: any) => (a[9].request.context.slots[0].prompt = sha('leak')),
    (a: any) => (a[10].charges[0].evidence.turn.schema = sha('bogus')),
    (a: any) => (a[10].charges[0].tokens = 1),
    (a: any) => (a.at(-1).detail.enabled = true),
  ]
  for (const mutate of damage) {
    const copy = structuredClone(events)
    mutate(copy)
    await assert.rejects(auditScreen(tasks, copy, 'seal', 'panel'))
  }
})
test('metered interruption costs count and an incomplete family never substitutes for a full comparison', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io, check } = synthetic(10)
  await assert.rejects(runScreen(tasks, db, 'seal', 'panel', io), /turn-integrity/)
  check()
  const events = db.events(protocol.campaign)
  await assert.rejects(auditScreen(tasks, events, 'seal', 'panel'))
  const partial = await auditScreen(tasks, events, 'seal', 'panel', true)
  assert('charged' in partial && partial.charged.calls === 10 && partial.charged.tokens === 140)
  assert.equal(partial.offers, 1)
  assert.equal(partial.stop, 'integrity')
  assert.equal(partial.ranking.p, null)
  assert.equal(partial.physical.calls, 5)
})

async function pause(io: Environment) {
  const db = new BudgetLedger(':memory:')
  let n = 0
  try {
    await assert.rejects(
      runScreen(tasks, db, 'seal', 'panel', {
        ...io,
        progress: () => {
          n++
        },
        before: () => {
          if (n === 16) throw Error('pause')
        },
      }),
      /pause/,
    )
    return {
      prefix: db.events(protocol.campaign),
      scope: 'seal',
      panel: 'panel',
      seal: 'amendment',
    }
  } finally {
    db.close()
  }
}
test('three problem lanes release in completion order while inference and scoring use fixed assignment order', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const fake = synthetic()
  const plan = await pause(fake.io)
  const prior = structuredClone(plan.prefix)
  const completed: number[] = []
  let unlock!: () => void
  const hold = new Promise<void>((resolve) => {
    unlock = resolve
  })
  let first = true,
    checking = 0,
    peak = 0
  const tip = await runParallel(tasks, db, plan, {
    ...fake.io,
    writer: async (level, format) => {
      if (first) {
        first = false
        await hold
      }
      return fake.io.writer(level, format)
    },
    check: async (...args) => {
      peak = Math.max(peak, ++checking)
      await defer()
      checking--
      return fake.io.check(...args)
    },
    progress: (event) => {
      completed.push((event as { finished: number }).finished)
      unlock()
    },
  })
  fake.check()
  assert.equal(peak, 1)
  assert(completed[0] !== 17 && completed.length === 24 && new Set(completed).size === 24)
  assert.deepEqual(plan.prefix, prior)
  const r = await auditParallel(tasks, db, plan)
  assert.equal(r.tip, tip)
  assert.equal(r.peak, 3)
  assert.equal(r.physical.calls, 200)
  assert.equal(r.physical.tokens, 2800)
  assert.equal(r.stop, 'no_retained_win')
  assert.deepEqual(
    r.rows.map((x) => x.target),
    tasks.slice(0, 40).map((t) => t.statementHash),
  )
  await assert.rejects(runParallel(tasks, db, plan, fake.io), /Single use/)
  await assert.rejects(auditParallel(tasks, db, { ...plan, seal: 'wrong' }))
  await assert.rejects(checkpoint(tasks, plan.prefix.slice(0, -2), 'seal', 'panel'))
  const original = db.events.bind(db)
  db.events = (name) => {
    const ev = original(name)
    if (name.endsWith('-16')) {
      const settlement = ev[1]
      assert(settlement.kind === 'settle')
      delete settlement.charges[0].evidence!.verifierSlot
    }
    return ev
  }
  await assert.rejects(auditParallel(tasks, db, plan))
})
test('a pause never resets the original clock or admits work past the full-family reserve', async (t) => {
  const fake = synthetic()
  const plan = await pause(fake.io)
  const db = new BudgetLedger(':memory:', () => plan.prefix[0].time + 39001000)
  t.after(() => db.close())
  await runParallel(tasks, db, plan, fake.io)
  const r = await auditParallel(tasks, db, plan)
  assert.equal(r.stop, 'reserve')
  assert.equal(r.offers, 16)
  assert.equal(r.wallMs, 39001000)
  assert.equal(r.peak, 0)
  assert.equal(r.physical.calls, 80)
  fake.check()
})
test('a failed concurrent worker drains outstanding work without replacement or an efficacy report', async (t) => {
  const fake = synthetic(81)
  const plan = await pause(fake.io)
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  await assert.rejects(runParallel(tasks, db, plan, fake.io))
  fake.check()
  const events = db.events(protocol.campaign + '-coordinator')
  assert.equal(events.filter((e) => e.kind === 'decision' && e.run === 'admit').length, 3)
  assert(!events.some((e) => e.kind === 'decision' && e.run === 'end'))
  for (const index of [16, 17, 18]) {
    const entries = db.events(protocol.campaign + '-coordinator-' + index)
    assert.equal(
      entries.filter((e) => e.kind === 'reserve').length,
      entries.filter((e) => e.kind === 'settle').length,
    )
  }
  await assert.rejects(auditParallel(tasks, db, plan))
})

function timeoutOutput(code: string) {
  const lines = code.trimEnd().split('\n')
  const line = lines.findIndex((x) => x.startsWith('theorem candidate ')) + 1
  return [
    {
      fileName: 'Helper.lean',
      severity: 'error',
      kind: 'runtime.maxHeartbeats',
      pos: { line, column: 0 },
      data: '(deterministic) timeout at a step, maximum number of heartbeats (4000000) has been reached',
    },
    {
      fileName: 'Helper.lean',
      severity: 'error',
      kind: '[anonymous]',
      pos: { line: lines.length - 1, column: 0 },
      data: "(kernel) unknown constant 'candidate'",
    },
  ]
    .map((x) => JSON.stringify(x))
    .join('\n')
}
test('a declaration timeout is an observed resource limit, never a proof or a normal rejection', () => {
  const code = candidate(tasks[0], { kind: 'direct', proof: 'simp' })
  const out = timeoutOutput(code)
  assert.throws(() => boundedInspection(code, { code: 1, out }), DeclarationLimit)
  for (const bad of [
    out.replace('Helper.lean', 'Elsewhere.lean'),
    out.replace('runtime.maxHeartbeats', 'other'),
    out.replace('unknown constant', 'missing'),
    out.slice(2),
    out.split('\n')[0],
  ]) {
    assert.equal(declarationTimeout(code, { code: 1, out: bad }), undefined)
  }
  assert.equal(declarationTimeout(code, { code: 0, out }), undefined)
})
test('resume only a bound, twice reproduced checker interruption and never regenerate exposed work', async (t) => {
  const fake = synthetic()
  const plan = await pause(fake.io)
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const fail: Environment = {
    ...fake.io,
    check: async (t, proof, ms) => {
      if (t === tasks[16] && proof === 'rfl') throw Error('checker')
      return fake.io.check(t, proof, ms)
    },
  }
  await assert.rejects(runParallel(tasks, db, plan, fail))
  const log = db.events(protocol.campaign + '-coordinator-16')
  const code = candidate(tasks[16], { kind: 'direct', proof: 'rfl' })
  const out = timeoutOutput(code)
  const point = {
    tip: log.at(-1)!.digest,
    source: sha(code),
    target: tasks[16].statementHash,
    code: 1,
    error: 'Checker resource fault',
    bytes: Buffer.byteLength(out),
    outputHash: sha(out),
  }
  const a = Date.now()
  const x = { ...point, start: a, end: a + 1 }
  const y = { ...point, start: a + 1, end: a + 2, raw: out }
  assert.throws(() => boundary(db, tasks, [x, { ...y, tip: sha('other') }]))
  assert.throws(() => boundary(db, tasks, [x, { ...y, raw: out + 'extraneous' }]))
  const anchor = boundary(db, tasks, [x, y])
  db.now = () => Date.now() + 10
  const change = { ...plan, recovery: { anchor, seal: sha('continuation') } }
  const tip = await runParallel(tasks, db, change, fake.io)
  const r = await auditParallel(tasks, db, change)
  assert.equal(r.tip, tip)
  assert.equal(r.rows[16].second?.status, 'declaration_limit')
  assert.equal(r.rows[16].pair, null)
  assert.equal(r.physical.calls, 197)
  assert.equal(fake.sent.length, 197)
  assert.equal(r.paired, 39)
  assert.deepEqual(boundary(db, tasks, [x, y], anchor.count), anchor)
  await assert.rejects(runParallel(tasks, db, change, fake.io), /Single use/)
  await assert.rejects(auditParallel(tasks, db, plan))
  fake.check()
})

test('linter exhaustion cannot earn a proof or trigger a new review from its trailing axiom report', () => {
  const code = candidate(tasks[4], { kind: 'direct', proof: 'simp' })
  const lines = code.trimEnd().split('\n')
  const header = lines.findIndex((x) => x.startsWith('theorem candidate ')) + 1
  const out = [
    {
      fileName: 'Helper.lean',
      severity: 'error',
      kind: '[anonymous]',
      pos: { line: header, column: 0 },
      data: 'linter Lean.Linter.constructorNameAsVariable failed: maximum recursion depth has been reached',
    },
    {
      fileName: 'Helper.lean',
      severity: 'information',
      pos: { line: lines.length, column: 0 },
      data: "'candidate' depends on axioms: [propext, Classical.choice, Quot.sound]",
    },
  ]
    .map((m) => JSON.stringify(m))
    .join('\n')
  assert.throws(() => boundedInspection(code, { code: 1, out }), DeclarationLimit)
  assert.equal(
    declarationTimeout(code, { code: 1, out: out.replace('linter Lean.Linter.', 'other ') }),
    undefined,
  )
  assert.equal(declarationTimeout(code, { code: 1, out: out.split('\n')[0] }), undefined)
})
test('a lost retained conversation disables the fixed test and the extension, without making up a repair', () => {
  const rows = sample(40, 25)
  for (const r of rows.slice(25)) r.pair!.xhigh = make(null, 'verified')
  assert(ranking(rows).signal)
  for (const r of rows.slice(0, 2)) {
    r.interruption = 'repair_unavailable'
    r.second = null
    r.pair = null
  }
  assert.equal(decide(rows), 'incomplete')
  const result = report(rows, 'incomplete')
  assert.equal(result.ranking.p, null)
  assert.equal(result.ranking.signal, false)
  assert.equal(result.interruptions, 2)
  assert.equal(result.physical.calls, 192)
  assert.equal(result.paired, 38)
  assert.equal(result.enabled, false)
})

test('shadow priority keeps every family, sorts ties stably, and refuses access to future evidence', () => {
  const offers = ['partial', 'complete', 'none', 'complete'].map((route, i) => ({
    family: String(i),
    status: 'rejected',
    route,
  }))
  const saved = structuredClone(offers)
  const plan = repairPriority(offers)
  assert.deepEqual(offers, saved)
  assert.deepEqual(plan.original, ['0', '1', '2', '3'])
  assert.deepEqual(plan.proposed, ['1', '3', '0', '2'])
  assert.equal(plan.enabled, false)
  assert.equal(plan.probability, null)
  for (const extra of [
    { outcome: 'verified' },
    { tokens: 4 },
    { route: 'maybe' },
    { status: 'invalid' },
    { status: 'verified' },
    { route: null },
  ]) {
    assert.throws(() => repairPriority([{ ...offers[0], ...extra }]))
  }
  assert.throws(() => repairPriority([...offers, offers[0]]))
})
test('charge all probes before ordered repair replay and stop at a missing cost in either queue', () => {
  const rows = sample(4, 2)
  rows[0].second = null
  rows[0].pair = null
  rows[0].interruption = 'repair_unavailable'
  rows[2].second = make('complete', 'verified')
  rows[2].pair = null
  rows[3].first = make('partial', 'verified')
  rows[3].second = null
  rows[3].pair = null
  const r = repairCurve(rows)
  assert(r.original.blocked && r.proposed.blocked && r.exploratory && !r.enabled)
  assert.deepEqual(
    r.original.curve.map((x) => [x.repairs, x.solved, x.spent.calls]),
    [[0, 1, 4]],
  )
  assert.deepEqual(
    r.proposed.curve.map((x) => [x.repairs, x.solved, x.spent.calls]),
    [
      [0, 1, 4],
      [1, 2, 5],
    ],
  )
})
