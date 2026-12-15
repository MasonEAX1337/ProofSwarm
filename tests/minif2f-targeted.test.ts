import { timeoutCharge } from '../benchmarks/minif2f/targeted-panel.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { candidate } from '../benchmarks/minif2f/verify.ts'
import { sha } from '../verifier/official/pins.ts'
import { cost } from '../benchmarks/minif2f/budget-study.ts'
import { schemaHash } from '../benchmarks/minif2f/submissions.ts'
import { mask } from '../benchmarks/minif2f/targeted-controls.ts'
import { fixtures, rehearse } from '../benchmarks/minif2f/phase12.ts'
import { locate, probe, splice } from '../benchmarks/minif2f/targeted.ts'
import {
  protocol,
  insert,
  assign,
  runPairs,
  compare,
  tail,
  stopping,
  promptFor,
  type Pair,
} from '../benchmarks/minif2f/targeted-study.ts'

test('recover UTF8 boundaries from Lean, never reinterpret the printed type or admit an inline tail', () => {
  const c = fixtures()[0]
  const proof = 'classical\nhave h₁ : n = 0 := by\n  fail\nexact ⟨h₁, trivial⟩'
  const input = probe(c.task, proof)
  const buf = Buffer.from(input.code)
  const start = buf.lastIndexOf('have h₁'),
    rhs = buf.indexOf('by\n', start),
    stop = buf.indexOf('fail', rhs) + 4
  const line = input.code.split('\n').indexOf('  ps_locate') + 1
  function out(lo = start, hi = stop) {
    return {
      code: 1,
      out: JSON.stringify({
        severity: 'error',
        fileName: 'Helper.lean',
        pos: { line, column: 2 },
        data:
          'PS_LOCATE ' +
          JSON.stringify({ start: lo, rhs, stop: hi, name: 'h₁', gap: 'display only' }),
      }),
    }
  }
  const g = locate(input, out())
  assert(g && g.start === 1 && g.stop === 3)
  assert.equal(splice(c.task, proof, g, 'exact a'), proof.replace('fail', 'exact a'))
  assert.equal(locate(input, out(start, stop - 1)), null)
  assert.throws(() => locate(input, { ...out(), code: 0 }))
  assert.equal(locate(input, { code: 1, out: out().out + '\n' + out().out }), null)
  assert.throws(() => splice(c.task, proof + ' ', { ...g, source: 'stale' }, 'exact a'))
  assert.throws(() => splice(c.task, proof, g, 'sorry'))
  assert.throws(() => probe({ ...c.task, split: 'Test' }, proof))
})
test('both writers see the same failure and local proposition without an answer or target id', () => {
  const cs = fixtures()
  const plan = assign(cs)
  assert.deepEqual(plan, assign([...cs].reverse()))
  assert.equal(plan.filter((x) => x.order[0] === 'whole').length, 4)
  assert.throws(() => assign([cs[0], cs[0]]))
  for (const c of cs) {
    const [a, b] = (['targeted', 'whole'] as const).map((arm) => promptFor(c, arm))
    assert.equal(a.slice(0, a.lastIndexOf('\n')), b.slice(0, b.lastIndexOf('\n')))
    assert(a.includes(c.log) && a.includes(c.gap.goal) && !a.includes(c.task.id))
    assert(a.includes('ONLY tactics') && b.includes('FULL original theorem'))
    assert.deepEqual(insert(c, 'exact a'), { proof: c.proof.replace('fail', 'exact a') })
    assert.deepEqual(insert(c, 'skip\n'.repeat(99) + 'exact a'), { issue: 'line_limit' })
    assert.deepEqual(insert(c, 'admit'), { issue: 'placeholder' })
  }
})
test('three-lane synthetic execution is replayable with independent replies and a serial checker', async () => {
  assert.deepEqual(await rehearse(), {
    writers: 16,
    closed: 16,
    checks: 16,
    peak: 3,
    providerCalls: 0,
  })
})
test('invalid fragments cost a turn, replay detects an edited journal and the live ledger cannot restart', async () => {
  const db = new BudgetLedger(':memory:'),
    cases = fixtures(3)
  let n = 0,
    verified = 0
  try {
    const result = await runPairs(db, cases, 'scope', 'panel', 42, {
      before() {},
      writer: async (effort) => {
        const thread = sha('worker' + ++n)
        return {
          close() {},
          ask: async (text) => {
            const proof = text.includes('ONLY tactics') ? 'sorry' : 'exact ⟨a, trivial⟩'
            const usage = {
              inputTokens: 10,
              cachedInputTokens: 0,
              outputTokens: 5,
              reasoningOutputTokens: 0,
              totalTokens: 15,
            }
            return {
              thread,
              turn: sha(thread),
              model: protocol.model,
              effort,
              usage,
              cumulative: usage,
              schema: schemaHash('attempt'),
              response: JSON.stringify({ proof, note: '' }),
            }
          },
        }
      },
      check: async (t, proof) => {
        verified++
        return {
          ok: false,
          log: 'test',
          panel: 'panel',
          target: t.statementHash,
          source: sha(candidate(t, { kind: 'direct', proof })),
        }
      },
    })
    assert.equal(verified, 3)
    assert.equal(result.physical.tokens, 90)
    assert.equal(result.comparison.totals.targeted.used.tokens, 45)
    assert(result.pairs.every((x) => x.results.targeted.issue === 'placeholder'))
    await assert.rejects(
      runPairs(db, cases, 'scope', 'panel', 42, {
        before() {},
        writer: async () => {
          throw Error()
        },
        check: async () => {
          throw Error()
        },
      }),
      /Already started/,
    )
    db.db.exec("DROP TRIGGER immutable_event; UPDATE events SET body='{}' WHERE seq=2")
    await assert.rejects(runPairs(db, cases, 'scope', 'panel', 42), /Invalid ledger digest/)
  } finally {
    db.close()
  }
})
test('paired effects distinguish a useful intervention from a tie, underpowered run or an expensive win', () => {
  const entry = (win: boolean) => ({
    cost: { ...cost(), calls: 1, activeMs: 100, tokens: 10 },
    issue: null,
    status: win ? 'verified' : 'rejected',
  })
  const rows: Pair[] = Array.from({ length: 12 }, (_, i) => ({
    index: i,
    family: 'f' + i,
    target: 't' + i,
    phase: 1,
    first: 'targeted',
    results: { targeted: entry(true), whole: entry(i < 6) },
  }))
  assert.equal(tail(0, 0), 1)
  assert.equal(tail(4, 1), 6 / 32)
  const r = compare(rows, 45, 'complete')
  assert.equal(r.p, 1 / 64)
  assert(r.replicate && r.both === 6 && r.w === 6 && !r.l)
  assert.equal(r.joint.targeted.used.activeMs, 1245)
  assert(!compare(rows.slice(6), 45, 'complete').replicate)
  assert.equal(compare(rows, 0, 'reserve').p, null)
  rows[0].results.targeted.cost.tokens = 110
  assert(!compare(rows, 0, 'complete').replicate)
  assert.equal(compare(rows, 0, 'complete').joint.targeted.used.calls, 2)
  for (const x of rows) x.results.targeted = entry(false)
  assert.equal(stopping(rows, 18), 'unreachable')
  assert.equal(stopping(rows, 36), null)
  assert.equal(stopping(rows, 12), 'complete')
})
test('mask only the proof body, keep the original tail and reject short or unused lemmas', () => {
  const raw = 'classical\nhave h₁ : P := by\n  obtain a := b\n  apply k\n  exact a\nexact f h₁'
  assert.deepEqual(mask(raw), {
    start: 1,
    proof: 'classical\nhave h₁ : P := by\n  fail\nexact f h₁',
  })
  assert.equal(mask(raw.replace('f h₁', 'a')), undefined)
  assert.equal(mask(raw.replace('  apply k\n', '')), undefined)
})
test('separate synthetic cohort has its own report and shares one cap without repeated families', async () => {
  const db = new BudgetLedger(':memory:')
  const all = fixtures(15)
  const natural = all.slice(0, 3),
    secondary = { cases: all.slice(3), ms: 90 }
  let n = 0
  try {
    await assert.rejects(
      runPairs(db, natural, 'scope', 'panel', 100, undefined, { cases: all.slice(0, 12), ms: 10 }),
    )
    const x = await runPairs(
      db,
      natural,
      'scope',
      'panel',
      100,
      {
        before() {},
        writer: async (effort) => {
          const thread = sha('worker' + ++n)
          return {
            close() {},
            ask: async () => {
              const usage = {
                inputTokens: 10,
                cachedInputTokens: 0,
                outputTokens: 5,
                reasoningOutputTokens: 0,
                totalTokens: 15,
              }
              return {
                thread,
                turn: sha(thread),
                model: protocol.model,
                effort,
                usage,
                cumulative: usage,
                schema: schemaHash('attempt'),
                response: JSON.stringify({ proof: 'sorry', note: '' }),
              }
            },
          }
        },
        check: async () => {
          throw Error()
        },
      },
      secondary,
    )
    assert.equal(x.physical.calls, 30)
    assert.equal(x.comparison.n, 3)
    assert.equal(x.controlled?.n, 12)
    assert.equal(x.controlled?.totals.targeted.used.checkerMs, 90)
    assert.equal(x.comparison.totals.whole.used.checkerMs, 100)
    assert.deepEqual(x, await runPairs(db, natural, 'scope', 'panel', 100, undefined, secondary))
  } finally {
    db.close()
  }
})
test('only a timeout on the exact next source can close a screen within its cap', () => {
  const binding = { tip: 'abc', source: 'def', code: '123' }
  const x = { binding, count: 5, ms: 60100 }
  assert.equal(timeoutCharge(x, binding, 5, 790000), 60100)
  assert.throws(() => timeoutCharge(x, { ...binding, source: 'another' }, 5, 0))
  assert.throws(() => timeoutCharge(x, binding, 6, 0))
  assert.throws(() => timeoutCharge({ ...x, ms: 1 }, binding, 5, 0))
  assert.throws(() => timeoutCharge(x, binding, 5, 840000))
})
