import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execute, WorkerOutputLimit } from '../server/adapters.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { contestWorkerHash } from '../server/mathlib.ts'
import { proofBody } from '../server/proofs.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import { candidate } from '../benchmarks/minif2f/verify.ts'
import { itemIssue, SessionFault } from '../benchmarks/minif2f/threads.ts'
import { schemaHash } from '../benchmarks/minif2f/submissions.ts'
import { type Environment, cost } from '../benchmarks/minif2f/budget-study.ts'
import { standalone } from '../benchmarks/minif2f/escalation-panel.ts'
import {
  auditThird,
  runThird,
  reviewOpening,
  inspectThird,
  protocol,
  comparePrefixes,
  thirdPrompt,
} from '../benchmarks/minif2f/third-study.ts'
import {
  rules,
  needControl,
  formats,
  summary,
  decision,
  chance,
  conclude,
  type Case,
  type Result,
} from '../benchmarks/minif2f/third-evidence.ts'

const tasks = Array.from({ length: 120 }, (_, i) => {
  const id = 'putnam_' + (1950 + Math.floor(i / 5)) + '_a' + ((i % 5) + 2)
  return standalone(
    id,
    'import Mathlib\n\n/-- fixture -/\ntheorem ' + id + ' (n : ℕ) : n ≤ n + ' + i + ' :=\nsorry\n',
  )!
})
const ok: Result = { status: 'verified', issue: null },
  bad: Result = { status: 'rejected', issue: null },
  invalid: Result = { status: 'invalid', issue: 'empty' }
function rows(n: number, m: number, w: number, l: number, formatWins = 0): Case[] {
  return Array.from({ length: n }, (_, i) => ({
    target: String(i),
    band: i % 2 ? 'late' : 'early',
    first: i < m ? bad : ok,
    original:
      i < 40 || (formatWins >= 3 && formatWins < 10 && i < 80)
        ? i < formatWins
          ? invalid
          : ok
        : null,
    second: i < m ? bad : null,
    third: i < m ? { xhigh: i < w ? ok : bad, medium: i >= w && i < w + l ? ok : bad } : null,
  }))
}

test('allow only whole, explicitly checked library names at the command filter', () => {
  for (const name of [
    'Polynomial.eval',
    'Polynomial.eval_C',
    'Polynomial.eval_X',
    'Polynomial.eval_add',
    'Polynomial.eval_mul',
    'Polynomial.eval_pow',
    'Matrix.trace',
    'MvPolynomial.eval',
  ]) {
    const body = 'rw [' + name + ']'
    assert.equal(proofBody(body), body)
    for (const extra of [
      '#eval 1',
      'eval',
      'trace_state',
      'Lean.Meta.evalTactic',
      'run_tac pure ()',
      'native_decide',
      'apply?',
      'sorry',
    ])
      assert.throws(() => proofBody(body + '\n' + extra))
  }
  for (const name of [
    'p.eval',
    'trace',
    'Matrix.trace_state',
    'NotPolynomial.eval',
    'Polynomial.evalTactic',
    "Polynomial.eval'",
    'Polynomial.eval?',
    'Matrix.trace!',
    'Foo.Polynomial.eval',
    'Polynomial.eval.foo',
    'MvPolynomial.eval_add',
    'polynomial.eval',
    'Polynomial.eval₂',
  ])
    assert.throws(() => proofBody('exact ' + name))
  assert.match(
    thirdPrompt({ ...tasks[0], statement: '(f : Polynomial ℕ) : f.eval 0 = 0' }),
    /fully qualified/,
  )
  assert.doesNotMatch(thirdPrompt(tasks[0]), /fully qualified Polynomial/)
})
test('format qualification gets a separate error allowance and never changes the triggers', () => {
  assert.equal(rules.alphaFirst + rules.alphaLast + rules.alphaThird, 0.05)
  assert(needControl(rows(39, 12, 2, 1)))
  assert(!needControl(rows(40, 12, 2, 1, 2)))
  assert(needControl(rows(40, 12, 2, 1, 3)))
  assert(needControl(rows(40, 12, 2, 1, 9)))
  assert(!needControl(rows(40, 12, 2, 1, 10)))
  assert.equal(formats(rows(40, 12, 2, 1, 10)).p, 2 / 1024)
  assert(formats(rows(40, 12, 2, 1, 10)).improved)
  assert(!formats(rows(40, 12, 2, 1, 9)).improved)
  assert.equal(formats(rows(55, 12, 2, 1, 8)).p, null)
  assert(formats(rows(80, 12, 2, 1, 8)).improved)
  assert.deepEqual(summary(rows(40, 12, 2, 1, 10)), summary(rows(40, 12, 2, 1, 0)))
  const low = rows(40, 12, 2, 1)
  for (const r of low.slice(-9)) r.first = invalid
  assert.equal(decision(low).stop, 'poor_format')
  low.at(-1)!.first = ok
  assert.equal(decision(low).stop, null)
  assert.equal(decision(rows(40, 3, 1, 0)).stop, 'few_pairs')
})
test('stop for unproductive comparisons and test third calls once at the planned end', () => {
  assert.equal(decision(rows(39, 30, 0, 0)).stop, null)
  assert.equal(decision(rows(40, 24, 0, 0)).stop, 'no_gain')
  assert.equal(decision(rows(40, 23, 0, 0)).stop, null)
  const at24 = rows(60, 24, 0, 0)
  ;[at24[23].third, at24[59].third] = [null, at24[23].third]
  at24[23].second = ok
  at24[59].first = bad
  at24[59].second = bad
  assert.equal(decision(at24).stop, 'no_gain')
  assert.equal(decision(rows(40, 40, 1, 2)).stop, 'futility')
  assert.equal(decision(rows(40, 40, 10, 1)).stop, null)
  assert.equal(chance(6, 0, 0), 1)
  assert.equal(chance(5, 0, 0), 0)
  assert(chance(4, 0, 20) >= chance(4, 0, 8))
  assert.throws(() => chance(30, 11, 2))
  assert.equal(decision(rows(120, 23, 6, 0)).stop, 'few_pairs')
  assert.equal(decision(rows(120, 24, 6, 0)).stop, 'complete')
  assert.equal(decision(rows(92, 60, 15, 1)).stop, 'complete')
  assert.equal(conclude(rows(60, 40, 10, 0), 'reserve', 2).p, null)
  const good = rows(120, 40, 6, 0)
  assert(conclude(good, 'complete', 1.25).signal)
  assert(!conclude(good, 'complete', 1.24).signal)
  assert(!conclude(rows(120, 41, 6, 0), 'complete', 3).signal)
  for (const r of good.slice(0, 6)) r.third!.medium = invalid
  assert(!conclude(good, 'complete', 2).signal)
  assert.throws(() => decision([...good.slice(0, 2), good[1]]))
})
test('cost replays stop on the first whole problem outside the allowance', () => {
  const c = (n: number) => ({ ...cost(), tokens: n, activeMs: 2 * n })
  const charges = [
    { continue: c(2), medium: c(3), xhigh: c(7) },
    { continue: c(3), medium: c(2), xhigh: c(3) },
  ]
  const v = comparePrefixes(rows(2, 2, 1, 1), charges, {
    continue: c(5),
    medium: c(5),
    xhigh: c(10),
  })
  assert.equal(v.tokens.limit, 5)
  assert.deepEqual(v.tokens.xhigh, { spent: 0, reached: 0, verified: 0 })
  assert.deepEqual(v.activeMs.medium, { spent: 10, reached: 2, verified: 1 })
  assert.equal(v.fixed.tokens.xhigh.verified, 1)
})

function fake(failures = false, extend = false, interrupt = false) {
  let worker = 0,
    turn = 0,
    closed = 0,
    idx = -1,
    originals = 0
  const log: { thread: string; text: string; effort: string; format: string }[] = []
  const io: Environment = {
    before() {},
    writer: async (effort, format) => {
      assert(format)
      const thread = sha('s' + ++worker)
      let calls = 0
      const u = (m: number) => ({
        inputTokens: 10 * m,
        cachedInputTokens: 5 * m,
        outputTokens: 4 * m,
        reasoningOutputTokens: (effort === 'medium' ? 1 : 3) * m,
        totalTokens: 14 * m,
      })
      return {
        close() {
          closed++
        },
        ask: async (text) => {
          log.push({ thread, text, effort, format })
          const revisit = text.includes('Previous technique note')
          if (!revisit && format === 'attempt') idx++
          if (interrupt && idx === 82)
            throw new SessionFault('turn-integrity', u(1), 'provider_event')
          let proof = effort === 'xhigh' || format === 'original' ? 'omega' : calls ? 'rfl' : 'simp'
          if (extend) {
            if (format === 'original' && ++originals <= 8) proof = ''
            if (format === 'attempt' && !revisit && idx % 2) proof = 'omega'
          }
          if (failures && format === 'attempt') {
            if (!revisit && idx % 4 === 0) proof = 'axiom undisclosed : False'
            if (!revisit && idx % 4 === 1) proof = 'omega'
            if (calls && idx % 4 === 2) proof = 'skip'
          }
          return {
            thread,
            turn: sha('turn' + ++turn),
            model: protocol.model,
            effort,
            schema: schemaHash(format),
            response: JSON.stringify({ proof, note: 'technique' }),
            usage: u(1),
            cumulative: u(++calls),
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
      return {
        ok: false,
        log: proof === 'rfl' ? 'second diagnostic' : 'first diagnostic',
        source,
        target,
        panel,
      }
    },
  }
  return { io, log, done: () => assert.equal(worker, closed) }
}
test('two checked rejections trigger exactly two fresh writers with identical first packets', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io, log, done } = fake()
  const tip = await runThird(tasks, db, 'seal', 'panel', io)
  done()
  const events = db.events(protocol.campaign)
  const r = await auditThird(tasks, events, 'seal', 'panel')
  assert.equal(tip, r.tip)
  assert.equal(r.stop, 'complete')
  assert.equal(r.physical.calls, 280)
  assert.equal(r.control.calls, 40)
  assert.equal(r.totals.medium.calls, 180)
  assert.equal(r.totals.xhigh.calls, 180)
  assert.equal(r.totals.continue.calls, 120)
  assert.equal(r.all.xhigh, 60)
  assert.equal(r.all.medium, 0)
  assert(r.signal)
  const first = log.slice(0, 2).find((l) => l.format === 'attempt')!
  const [a, b, c] = log.slice(2, 5)
  assert.equal(a.thread, first.thread)
  assert.equal(new Set([a.thread, b.thread, c.thread]).size, 3)
  assert.equal(a.text, b.text)
  assert.equal(b.text, c.text)
  assert.match(b.text, /first diagnostic/)
  assert.doesNotMatch(b.text, /second diagnostic/)
  assert.notEqual(b.effort, c.effort)
  await assert.rejects(runThird(tasks, db, 'seal', 'panel', io), /Single use/)
  await assert.rejects(auditThird(tasks, events.slice(0, -1), 'seal', 'panel'))
  await assert.rejects(auditThird(tasks, events, 'other', 'panel'))
  for (const mutate of [
    (e: any[]) => (e[5].request.context.slots[0].prompt = 'other'),
    (e: any[]) => (e[4].charges[0].evidence.turn.thread = sha('fresh')),
    (e: any[]) => (e[6].charges[0].evidence.turn.thread = e[4].charges[0].evidence.turn.thread),
    (e: any[]) => (e[4].charges[0].evidence.turn.schema = 'wrong'),
    (e: any[]) =>
      e[6].charges.find((c: any) => c.evidence.checks.length === 2).evidence.checks.pop(),
    (e: any[]) => e[4].charges[0].tokens++,
    (e: any[]) => (e[2].time += 4000000),
    (e: any[]) => (e.at(-1).detail.signal = false),
  ]) {
    const edited = structuredClone(events)
    mutate(edited)
    await assert.rejects(auditThird(tasks, edited, 'seal', 'panel'))
  }
})
test('invalid input ends that branch without retaining its text or crediting controls', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io, done } = fake(true)
  await runThird(tasks, db, 'seal', 'panel', io)
  done()
  const events = db.events(protocol.campaign)
  const r = await auditThird(tasks, events, 'seal', 'panel')
  assert.equal(r.stop, 'poor_format')
  assert.equal(r.p, null)
  assert.equal(r.all.direct, 10)
  assert.equal(r.all.second, 20)
  assert.equal(r.all.headToHead.n, 10)
  assert.equal(r.rows[0].first.issue, 'command')
  assert.equal(r.rows[2].second?.issue, 'no_op')
  assert(!JSON.stringify(events).includes('undisclosed'))
})
test('over-budget calls and missing usage stop dispatch with the reservation charged', async (t) => {
  for (const unknown of [true, false]) {
    const db = new BudgetLedger(':memory:')
    t.after(() => db.close())
    const { io } = fake()
    const open = io.writer
    io.writer = async (effort, format) => {
      const w = await open(effort, format)
      return {
        ...w,
        ask: async (text, ms) => {
          if (unknown) throw Error('missing meter')
          const u = await w.ask(text, ms)
          u.usage.totalTokens = 30001
          return u
        },
      }
    }
    await assert.rejects(runThird(tasks, db, 'seal', 'panel', io), /Stopped after settlement/)
    const events = db.events(protocol.campaign)
    assert.equal(events.length, 3)
    assert.equal(events[2].kind, 'settle')
    await assert.rejects(auditThird(tasks, events, 'seal', 'panel'))
  }
})

test('intermediate reliability gains extend controls once and stop at 80 without extra proposals', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io, done } = fake(false, true)
  await runThird(tasks, db, 'seal', 'panel', io)
  done()
  const r = await auditThird(tasks, db.events(protocol.campaign), 'seal', 'panel')
  assert.equal(r.stop, 'complete')
  assert.equal(r.all.offered, 119)
  assert.equal(r.control.calls, 80)
  assert.equal(r.physical.calls, 119 + 80 + 3 * 60)
  assert.equal(r.format.first.improved, false)
  assert.equal(r.format.improved, true)
  assert.equal(r.all.continued, 59)
  assert.equal(r.all.xhigh, 119)
  assert.equal(r.all.medium, 59)
})
test('a depleted clock prevents the next reservation and never authorizes inference', async (t) => {
  let ms = 0
  const db = new BudgetLedger(':memory:', () => ms)
  t.after(() => db.close())
  const { io, done } = fake()
  io.progress = () => {
    ms = (protocol.caps.seconds - protocol.family.seconds + 1) * 1000
  }
  await runThird(tasks, db, 'seal', 'panel', io)
  done()
  const r = await auditThird(tasks, db.events(protocol.campaign), 'seal', 'panel')
  assert.equal(r.stop, 'reserve')
  assert.equal(r.physical.calls, 5)
  assert.equal(r.p, null)
  assert.equal(r.format.p, null)
})
test('recognize the worker stream bound without returning truncated output or allowing it to trigger repair', async (t) => {
  for (const stream of ['stdout', 'stderr'] as const) {
    await assert.rejects(
      execute(process.execPath, ['-e', 'process.' + stream + ".write('x'.repeat(1200000))"], 5000),
      (e: unknown) =>
        e instanceof WorkerOutputLimit &&
        e.stream === stream &&
        e.bytes === 1048576 &&
        e.message.length < 50,
    )
    const db = new BudgetLedger(':memory:')
    t.after(() => db.close())
    const { io } = fake()
    io.check = async () => {
      throw new WorkerOutputLimit(stream)
    }
    if (stream === 'stderr') {
      await assert.rejects(runThird(tasks, db, 'seal', 'panel', io), /checker/)
    } else {
      await runThird(tasks, db, 'seal', 'panel', io)
      const events = db.events(protocol.campaign)
      const r = await auditThird(tasks, events, 'seal', 'panel')
      assert.equal(r.all.firstVerdicts, 0)
      assert.equal(r.all.second, 0)
      assert.equal(r.physical.calls, 80)
      assert.equal(r.rows[0].first.status, 'output_limit')
      const e = events[2]
      assert(e.kind === 'settle' && e.charges[0].evidence)
      e.charges[0].evidence.outputLimit = { stream, source: 'other', bytes: 1048576 }
      await assert.rejects(auditThird(tasks, events, 'seal', 'panel'))
    }
  }
})

test('a doubly reproduced output limit permits only a charged suffix with a negative control', async (t) => {
  let ms = 100
  const db = new BudgetLedger(':memory:', () => ms++)
  t.after(() => db.close())
  const pool = [...tasks]
  const n = pool.findIndex(
    (t, i) =>
      i % 5 < 2 && parseInt(sha(protocol.campaign + '|' + t.statementHash + '|0')[0], 16) % 2 === 0,
  )
  ;[pool[0], pool[n]] = [pool[n], pool[0]]
  const { io, log, done } = fake()
  const check = io.check
  io.check = async () => {
    throw Error('checker')
  }
  await assert.rejects(runThird(pool, db, 'seal', 'panel', io), /checker/)
  io.check = check
  const prefix = db.events(protocol.campaign)
  assert.equal(prefix.length, 3)
  const tail = prefix[2]
  assert(tail.kind === 'settle')
  const records = [0, 0, 1, 1].map((slot, i) => ({
    slot,
    tip: tail.digest,
    run: 1 + (i % 2),
    started: ms++,
    ended: ms++,
    source: sha(
      candidate(pool[0], { kind: 'direct', proof: String(tail.charges[slot].evidence?.proof) }),
    ),
    ...(slot === 0
      ? { limit: { stream: 'stdout', bytes: 1048576 } }
      : {
          result: {
            code: 1,
            out: JSON.stringify({
              fileName: 'Helper.lean',
              pos: { line: 8, column: 0 },
              severity: 'error',
              data: 'unsolved goals',
            }),
          },
        }),
  }))
  const amendment = { entries: prefix.length, records, seal: sha('extension') }
  const inspect = (records: unknown[]) =>
    reviewOpening(pool, prefix, 'seal', 'panel', { ...amendment, records })
  await assert.rejects(inspect(records.slice(1)))
  await assert.rejects(inspect([{ ...records[0], source: sha('different') }, ...records.slice(1)]))
  await assert.rejects(
    inspect([{ ...records[0], limit: { stream: 'stderr', bytes: 1048576 } }, ...records.slice(1)]),
  )
  await assert.rejects(
    inspect([...records.slice(0, 3), { ...records[3], result: { code: 0, out: 'accepted' } }]),
  )
  const opening = await inspect(records)
  assert.equal(opening.detail.used, 1)
  assert.equal(opening.detail.diagnosticMs, 4)
  assert.deepEqual(db.events(protocol.campaign), prefix)
  const tip = await runThird(pool, db, 'seal', 'panel', io, amendment)
  done()
  const history = db.events(protocol.campaign)
  assert.deepEqual(history.slice(0, 3), prefix)
  assert(history[3].kind === 'decision' && history[3].run === 'output_limit')
  const report = await auditThird(pool, history, 'seal', 'panel', amendment)
  assert.equal(report.tip, tip)
  assert.equal(report.all.offered, 61)
  assert.equal(report.rows[0].first.status, 'output_limit')
  assert.equal(report.rows[0].original?.status, 'rejected')
  assert.equal(report.rows[0].second, null)
  assert.equal(report.physical.calls, 281)
  assert.equal(report.physical.calls, log.length)
  assert.equal(report.all.xhigh, 60)
  assert.equal(report.wallMs, history.at(-1)!.time - prefix[0].time)
  await assert.rejects(auditThird(pool, history, 'seal', 'panel'))
  await assert.rejects(
    auditThird(pool, history, 'seal', 'panel', { ...amendment, seal: sha('changed') }),
  )
  await assert.rejects(runThird(pool, db, 'seal', 'panel', io, amendment), /Single use/)
})

test('retain only a fixed item fault for unexpected messages', () => {
  const msg = { type: 'agentMessage', phase: 'final_answer', text: 'private' }
  assert.equal(itemIssue(msg, '', false), undefined)
  assert.equal(itemIssue(msg, '', true), 'multiple_answers')
  assert.equal(itemIssue({ ...msg, phase: 'commentary' }, '', false), 'unexpected_phase')
  assert.equal(itemIssue({ ...msg, memoryCitation: {} }, '', false), 'memory_citation')
  assert.equal(itemIssue({ type: 'reasoning' }, '', false), undefined)
  assert.equal(
    itemIssue({ type: 'userMessage', content: [{ text: 'changed' }] }, 'expected', false),
    'changed_input',
  )
  assert.equal(
    itemIssue({ type: 'userMessage', content: [{ text: 'ok' }] }, 'ok', false),
    undefined,
  )
  assert.equal(itemIssue({ type: 'unexpected' }, '', false), 'unexpected_item')
})
test('inspect a charged terminal turn without granting another call or a final test', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io, log, done } = fake(false, true, true)
  await assert.rejects(runThird(tasks, db, 'seal', 'panel', io), /turn-integrity/)
  done()
  const entries = db.events(protocol.campaign)
  await assert.rejects(auditThird(tasks, entries, 'seal', 'panel'), /Incomplete/)
  const r = await inspectThird(tasks, entries, 'seal', 'panel')
  assert.equal(r.all.offered, 82)
  assert.equal(r.interruption.offered, 83)
  assert.equal(r.interruption.reason, 'provider_event')
  assert.equal(r.charged.calls, r.physical.calls + 1)
  assert.equal(r.charged.calls, log.length)
  assert.equal(r.charged.tokens, r.physical.tokens + 14)
  assert.equal(r.charged.reasoning, null)
  assert.equal(r.format.n, 80)
  assert.equal(r.p, null)
  assert(!r.signal)
  assert.deepEqual(entries, db.events(protocol.campaign))
  await assert.rejects(runThird(tasks, db, 'seal', 'panel', io), /Single use/)
  const b = entries.at(-1)
  assert(b?.kind === 'settle' && b.charges[0].evidence)
  const e = b.charges[0].evidence
  delete e.integrity
  assert.equal((await inspectThird(tasks, entries, 'seal', 'panel')).interruption.reason, null)
  e.proof = 'unverified'
  await assert.rejects(inspectThird(tasks, entries, 'seal', 'panel'))
  e.proof = null
  b.charges[0].tokens = null
  await assert.rejects(inspectThird(tasks, entries, 'seal', 'panel'))
})
