import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { contestWorkerHash } from '../server/mathlib.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import { extract } from '../benchmarks/minif2f/panel.ts'
import { candidate } from '../benchmarks/minif2f/verify.ts'
import { putnamHeader } from '../benchmarks/minif2f/scaling-panel.ts'
import { contrasts, signFlip, type Result } from '../benchmarks/minif2f/effects.ts'
import { validateTurn } from '../benchmarks/minif2f/threads.ts'
import {
  study,
  conductStudy,
  auditStudy,
  inspectInterruption,
  type Environment,
} from '../benchmarks/minif2f/budget-study.ts'

const tasks = Array.from(
  { length: 32 },
  (_, i) =>
    extract('theorem imo_fixture_' + i + ' (x : ℕ) : x + ' + i + ' ≥ x := by\n  sorry', 'Valid')
      .rows[0],
)
const counts = (n = 1) => ({
  inputTokens: n * 10,
  outputTokens: n * 4,
  reasoningOutputTokens: n * 2,
  cachedInputTokens: n * 3,
  totalTokens: n * 14,
})
function fixture() {
  const seen: { id: string; text: string; level: string }[] = []
  let threads = 0,
    turns = 0
  const io: Environment = {
    before: () => {},
    writer: async (effort) => {
      const thread = sha('t' + ++threads)
      let n = 0
      return {
        close: () => {},
        ask: async (text) => {
          n++
          seen.push({ id: thread, text, level: effort })
          const ok = text.includes('bad tactic') && (effort === 'xhigh' || n === 1)
          return {
            response: JSON.stringify({ proof: ok ? 'omega' : 'skip', note: 'test note' }),
            thread,
            turn: sha('turn' + ++turns),
            model: study.model,
            effort,
            usage: counts(),
            cumulative: counts(n),
          }
        },
      }
    },
    check: async (t, proof) => {
      const source = sha(candidate(t, { kind: 'direct', proof })),
        target = t.statementHash,
        panel = 'pool'
      const log = "'candidate' does not depend on any axioms"
      if (proof === 'omega')
        return {
          ok: true,
          source,
          target,
          panel,
          log,
          receipt: {
            kind: 'miniF2F',
            source,
            worker: contestWorkerHash,
            pins: versions,
            audit: log,
          },
        }
      return { ok: false, source, target, panel, log: 'bad tactic' }
    },
  }
  return { io, seen }
}
test('real continuity, identical repair packets and one blinded call at each effort', async (t) => {
  const { io, seen } = fixture()
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const result = await conductStudy(tasks, db, 'seal', 'pool', io)
  assert.equal(result.stop, 'complete')
  assert.equal(result.physical.calls, 256)
  assert.equal(result.physical.tokens, 256 * 14)
  assert.equal(result.costs.medium.relay.calls, 64)
  assert.equal(result.costs.xhigh.stay.tokens, 64 * 14)
  assert.equal(result.medium.relayOverStay, 32)
  assert.equal(result.xhigh.relayOverStay, 0)
  assert.equal(result.tests?.find((x) => x.name === 'switchScaling')?.gain, -1)
  for (const effort of ['medium', 'xhigh']) {
    const chosen = seen.filter((x) => x.level === effort)
    for (let i = 0; i < chosen.length; i += 4) {
      const group = chosen.slice(i, i + 4)
      assert.equal(new Set(group.map((x) => x.id)).size, 3)
      assert.equal(group.filter((x) => x.text === group[0].text).length, 2)
      const repairs = group.filter((x) => x.text.includes('bad tactic'))
      assert.equal(repairs.length, 2)
      assert.equal(repairs[0].text, repairs[1].text)
      assert(repairs[0].text.includes('test note'))
      assert.equal(repairs.filter((x) => x.id === group[0].id).length, 1)
    }
  }
  const events = db.events(study.campaign)
  const replay = await auditStudy(tasks, events, 'seal', 'pool')
  assert.equal(replay.tip, result.tip)
  await assert.rejects(conductStudy(tasks, db, 'seal', 'pool', io))
  await assert.rejects(auditStudy(tasks, events, 'other', 'pool'))
  const change = events.find((e) => e.kind === 'settle' && e.charges.length === 3)
  assert(change?.kind === 'settle')
  const transcript = change.charges.map(
    (c) =>
      c.evidence!.turn as {
        thread: string
        usage: ReturnType<typeof counts>
        cumulative: ReturnType<typeof counts>
      },
  )
  const stay = transcript.find((x) => x.cumulative.totalTokens !== x.usage.totalTokens)!
  stay.thread = sha('impostor')
  await assert.rejects(auditStudy(tasks, events, 'seal', 'pool'))
})
test('skip both follow-ups and the blind control on direct wins or invalid probes', async (t) => {
  const { io } = fixture()
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const base = io.writer
  io.writer = async (effort) => {
    const w = await base(effort)
    return {
      close: w.close,
      ask: async (text, ms) => ({
        ...(await w.ask(text, ms)),
        response: JSON.stringify({ proof: effort === 'medium' ? 'sorry' : 'omega', note: '' }),
      }),
    }
  }
  const result = await conductStudy(tasks, db, 'seal', 'pool', io)
  assert.equal(result.physical.calls, 64)
  assert.equal(result.medium.triggered, 0)
  assert.equal(result.medium.stay, 0)
  assert.equal(result.xhigh.stay, 32)
  assert.equal(result.tests?.find((x) => x.name === 'budget')?.gain, 1)
  assert.equal(result.tests?.find((x) => x.name === 'switch')?.holm, 1)
  await auditStudy(tasks, db.events(study.campaign), 'seal', 'pool')
})
test('time reserve prevents further families, partial data never receive a test', async (t) => {
  let now = 0
  const { io } = fixture()
  const db = new BudgetLedger(':memory:', () => now)
  t.after(() => db.close())
  io.progress = () => {
    now += 14000000
  }
  const result = await conductStudy(tasks, db, 'seal', 'pool', io)
  assert.equal(result.stop, 'reserve')
  assert.equal(result.tests, null)
  assert.equal(result.physical.calls, 8)
  await auditStudy(tasks, db.events(study.campaign), 'seal', 'pool')
})
test('holdout, missing usage, invalid cumulative counters and worker errors fail closed', async (t) => {
  const { io } = fixture()
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  await assert.rejects(
    conductStudy(
      tasks.map((x) => ({ ...x, split: 'Test' })),
      db,
      'seal',
      'pool',
      io,
    ),
  )
  assert.equal(db.events(study.campaign).length, 0)
  assert.throws(() => validateTurn(counts(1), counts(1), counts(1)))
  assert.throws(() => validateTurn({ ...counts(), cachedInputTokens: 99 }, counts()))
  assert.throws(() => validateTurn({ ...counts(), reasoningOutputTokens: 99 }, counts()))
  for (const kind of ['meter', 'worker', 'overrun']) {
    const local = new BudgetLedger(':memory:')
    const { io } = fixture()
    const base = io.writer
    if (kind === 'meter')
      io.writer = async () => {
        throw Error('no account')
      }
    if (kind === 'worker')
      io.check = async () => {
        throw Error('worker failure')
      }
    if (kind === 'overrun')
      io.writer = async (effort) => {
        const w = await base(effort)
        return {
          close: w.close,
          ask: async (text, ms) => ({
            ...(await w.ask(text, ms)),
            usage: counts(5500),
            cumulative: counts(5500),
          }),
        }
      }
    await assert.rejects(conductStudy(tasks, local, 'seal', 'pool', io), /Stopped/)
    const events = local.events(study.campaign)
    assert.deepEqual(
      events.map((x) => x.kind),
      ['decision', 'reserve', 'settle'],
    )
    await assert.rejects(auditStudy(tasks, events, 'seal', 'pool'))
    local.close()
  }
})
test('joint family-level effects use exact two-sided sign flips and Holm correction', () => {
  assert.equal(signFlip([1, 1, -1, 0]), 1)
  assert.equal(signFlip([2, 1, 1, 0]), 0.25)
  assert.equal(signFlip([2, 1, -1]), 0.75)
  assert.equal(signFlip([0, 0, 0]), 1)
  const lvl = {
    probe: 'rejected',
    repairs: { stay: 'rejected', blind: 'verified', relay: 'verified' },
  } as const
  const rows: Result[] = Array.from({ length: 8 }, (_, i) => ({
    target: String(i),
    source: 'fixture',
    medium: lvl,
    xhigh: lvl,
  }))
  const tests = contrasts(rows)
  assert.equal(tests[0].raw, 2 / 256)
  assert.equal(tests[0].holm, 10 / 256)
  assert(tests.slice(1).every((x) => x.holm === 1))
  assert.throws(() => contrasts([...rows, rows[0]]))
})
test('Putnam extraction admits only exact bare, standalone statements', () => {
  const id = 'putnam_1988_a1',
    file = 'import Mathlib\n/-- Example -/\ntheorem ' + id + '\n(x : ℝ)\n: x = x :=\nsorry'
  const task = putnamHeader(id, file)!
  assert.equal(task.statement, '(x : ℝ) : x = x')
  assert.equal(task.stratum, 'putnam')
  for (const s of [
    file.replace('sorry', 'by rfl'),
    file.replace('/--', 'open Real\n/--'),
    file.replace('x = x', 'x = answer(x)'),
    file + '\\ntheorem fake : True := sorry',
  ])
    assert(!putnamHeader(id, s))
  assert(!putnamHeader('putnam_1999_a2', file))
})

test('two matching nested-limit checks permit only a descriptive unused block within the original clock', async (t) => {
  const db = new BudgetLedger(':memory:')
  t.after(() => db.close())
  const { io } = fixture()
  let n = 0
  const check = io.check
  io.check = async (...args) => {
    if (args[0] === tasks[12] && ++n === 2) throw Error('nested')
    return check(...args)
  }
  await assert.rejects(conductStudy(tasks, db, 'scope', 'pool', io), /checker/)
  const es = db.events(study.campaign)
  const code = candidate(tasks[12], { kind: 'direct', proof: 'skip' })
  const lines = code.trim().split('\n')
  const diagnostic = {
    kind: 'nested.runtime.maxRecDepth',
    severity: 'error',
    fileName: 'Helper.lean',
    pos: { line: lines.indexOf('  skip') + 1, column: 2 },
    data: 'Tactic failed with a nested error:\nmaximum recursion depth has been reached',
  }
  const audit = {
    kind: '[anonymous]',
    severity: 'information',
    fileName: 'Helper.lean',
    pos: { line: lines.length, column: 0 },
    data: "'candidate' depends on axioms: [sorryAx]",
  }
  const v = {
    source: sha(code),
    out: { code: 1, out: [diagnostic, audit].map((x) => JSON.stringify(x)).join('\n') },
  }
  const { prior, opening } = await inspectInterruption(tasks, es, 'scope', 'pool', [v, v])
  assert.equal(prior.rows.length, 12)
  assert.equal(prior.tests, null)
  assert.equal(opening.used, 13)
  assert.equal(opening.physical.calls, 98)
  await assert.rejects(inspectInterruption(tasks, es, 'scope', 'pool', [v, { ...v, source: 'x' }]))
  await assert.rejects(inspectInterruption(tasks, es, 'scope', 'pool', [v]))
  await assert.rejects(conductStudy(tasks, db, 'more', 'pool', io, { ...opening, used: 12 }))
  const r = await conductStudy(tasks, db, 'more', 'pool', io, opening)
  assert.equal(r.rows.length, 19)
  assert.equal(r.rows[0].target, tasks[13].statementHash)
  assert.equal(r.tests, null)
  const all = db.events(study.campaign)
  const audited = await auditStudy(tasks, all, 'more', 'pool', opening)
  assert.equal(audited.tip, r.tip)
  assert.equal(db.available(study.campaign, 'extra', study.caps, study.caps).calls, 6)
  await assert.rejects(conductStudy(tasks, db, 'more', 'pool', io, opening))
  await assert.rejects(
    auditStudy(tasks, all, 'more', 'pool', { ...opening, started: opening.started + 1 }),
  )
})
