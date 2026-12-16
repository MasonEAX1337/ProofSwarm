import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { hash, type Task } from '../benchmarks/minif2f/panel.ts'
import { formatSchema, model } from '../benchmarks/minif2f/threads.ts'
import { sha } from '../verifier/official/pins.ts'
import { proofBody } from '../server/proofs.ts'
import {
  selectHard,
  selectUnresolved,
  render,
  decode,
  drive,
  reconstruct,
  key,
  allowance,
  type IO,
  type Plan,
} from '../server/campaign/capability.ts'

const task: Task = {
  id: 'putnam_1900_b6',
  tier: 'advanced',
  stratum: 'putnam',
  family: 'fixture',
  split: 'Valid',
  opens: [],
  statement: '(a : ℕ) : a = a',
  proposition: '∀ (a : ℕ), a = a',
  sourceHash: 'source',
  statementHash: sha('∀ (a : ℕ), a = a'),
  shape: 'shape',
  line: 1,
  induction: null,
}
const prior = {
  target: task.statementHash,
  probe: 'rejected',
  repairs: { escalate: 'rejected', stay: 'rejected', relay: 'rejected' },
}
const plan: Plan = {
  target: task,
  caps: allowance('standard'),
  history: 'h',
  policy: 'p',
  environment: { revision: 'git', image: 'image', cli: 'cli', model },
}
test('M1 only one pinned last-position development failure can qualify', () => {
  assert.deepEqual(selectHard([task], [prior]), task)
  for (const t of [
    { ...task, split: 'Test' as const },
    { ...task, id: 'putnam_1900_b3' },
    { ...task, statementHash: 'different' },
  ])
    assert.throws(() => selectHard([t], [prior]))
  for (const row of [
    { ...prior, probe: 'invalid' },
    { ...prior, repairs: { ...prior.repairs, stay: 'verified' } },
    { ...prior, repairs: {} },
  ])
    assert.throws(() => selectHard([task], [row]))
  assert.throws(() => selectHard([task, task], [prior, prior]))
  assert.throws(() => allowance('unlimited'))
})
test('M1 prospective search excludes the recovered theorem and any later success', () => {
  const other = {
    ...task,
    id: 'putnam_1901_a6',
    family: 'independent',
    shape: 'different shape',
    statementHash: sha('other'),
  }
  const row = { ...prior, target: other.statementHash }
  const link = { target: row.target, family: sha(other.family) }
  const rejected = { status: 'rejected' }
  const pair = { ...link, phase: 5, results: { whole: rejected, retrieval: rejected } }
  const check = { ...link, baseline: { verified: false, limit: false }, matched: null }
  const pool = [task, other]
  const rows = [prior, row]
  assert.deepEqual(selectUnresolved(pool, rows, [pair], [check]), other)
  assert.throws(() => selectUnresolved([task], rows, [pair], [check]))
  assert.throws(() => selectUnresolved(pool, [prior], [pair], [check]))
  assert.throws(() => selectUnresolved(pool, rows, [], [check]))
  assert.throws(() => selectUnresolved(pool, rows, [pair], []))
  assert.throws(() =>
    selectUnresolved([task, { ...other, shape: task.shape }], rows, [pair], [check]),
  )
  for (const arm of ['whole', 'retrieval'])
    assert.throws(() =>
      selectUnresolved(
        pool,
        rows,
        [{ ...pair, results: { ...pair.results, [arm]: { status: 'verified' } } }],
        [check],
      ),
    )
  for (const bad of [
    { ...check, family: 'drift' },
    { ...check, matched: { verified: true, limit: false } },
    { ...check, baseline: { verified: false, limit: true } },
    { ...check, baseline: null },
  ])
    assert.throws(() => selectUnresolved(pool, rows, [pair], [bad]))
  assert.throws(() => selectUnresolved(pool, rows, [pair, pair], [check]))
})
test('M1 long research proofs preserve strict guards and exact original binders', () => {
  const proof = 'skip\n'.repeat(126) + 'rfl'
  assert.throws(() => proofBody(proof))
  assert(render(task, proof).includes('theorem candidate ' + task.statement + ' := by\n'))
  assert(render(task, proof).endsWith('example : PSGoal := @candidate\n#print axioms candidate\n'))
  for (const x of [
    'by rfl',
    'sorry',
    'exact candidate',
    'exact @candidate',
    'skip\nset_option autoImplicit true',
    'native_decide',
    'rfl\n#eval 4',
    'exact PSGoal',
    'exact?',
    '  admit',
    'skip\n'.repeat(510) + 'rfl',
  ]) {
    assert.throws(() => render(task, x), x)
    assert(!decode(JSON.stringify({ proof: x, note: 'private' })).proof)
  }
  assert.deepEqual(decode(JSON.stringify({ proof: 'by rfl', note: 'private' })), {
    issue: 'leading_by',
  })
})
function fixture() {
  let time = 0
  const db = new BudgetLedger(':memory:', () => time)
  const prompts: string[] = [],
    sources: string[] = []
  const io: IO = {
    async write(prompt, reset) {
      assert.equal(db.events(key).at(-1)?.kind, 'reserve')
      prompts.push(prompt)
      const n = prompts.length
      if (n === 1) assert(reset)
      const usage = {
        inputTokens: 12000,
        cachedInputTokens: 0,
        outputTokens: 8000,
        reasoningOutputTokens: 7000,
        totalTokens: 20000,
      }
      return {
        thread: 'thread',
        turn: 'turn' + n,
        model,
        effort: 'xhigh',
        schema: hash(formatSchema('tactics')),
        usage,
        ...decode(JSON.stringify({ proof: n === 1 ? 'exact h' : 'rfl', note: '' })),
      }
    },
    async check(code) {
      sources.push(code)
      const ok = code.includes('  rfl\n')
      return {
        ok,
        log: ok ? 'accepted' : 'unknown h',
        worker: 'w' + sources.length,
        source: sha(code),
        errors: ok ? 0 : 1,
      }
    },
    async diagnose() {
      return { progress: null, signatures: [] }
    },
  }
  const run = () => drive(db, plan, io)
  return { db, prompts, sources, io, run, advance: (ms: number) => (time += ms) }
}
test('M1 reserve, feed back the actual failure, verify twice and reconstruct without dispatch', async () => {
  const f = fixture()
  const r = await f.run()
  assert.equal(r.status, 'verified')
  assert.equal(r.calls, 2)
  assert.equal(r.tokens, 40000)
  assert.equal(r.reasoning, 14000)
  assert.equal(f.sources.length, 3)
  assert.equal(f.sources[1], f.sources[2])
  assert.match(f.prompts[1], /unknown h/)
  assert.match(f.prompts[1], /exact h/)
  assert.deepEqual(reconstruct(f.db), r)
  await assert.rejects(f.run())
  assert.equal(f.prompts.length, 2)
})
test('M1 fail closed on ambiguous usage, overrun, settings drift, disagreement and infrastructure failure', async () => {
  for (const mode of ['meter', 'over', 'time', 'effort', 'worker', 'replay', 'duplicate']) {
    const f = fixture(),
      write = f.io.write,
      check = f.io.check
    f.io.write = async (...args) => {
      const a = await write(...args)
      if (mode === 'meter') throw Error('unavailable')
      if (mode === 'time') f.advance(90000000)
      return {
        ...a,
        effort: mode === 'effort' ? 'medium' : a.effort,
        usage:
          mode === 'over' ? { ...a.usage!, inputTokens: 4000000, totalTokens: 4008000 } : a.usage,
      }
    }
    f.io.check = async (...args) => {
      if (mode === 'worker') throw Error('unavailable')
      const v = await check(...args)
      if (mode === 'duplicate') v.worker = 'w1'
      if (mode === 'replay' && f.sources.length === 3) return { ...v, ok: false }
      return v
    }
    const r = await f.run()
    assert.notEqual(r.status, 'verified', mode)
    assert.equal(f.prompts.length, ['replay', 'duplicate'].includes(mode) ? 2 : 1, mode)
    if (mode === 'meter') assert.equal(r.tokens, null)
    assert.deepEqual(reconstruct(f.db), r)
  }
})
test('M1 a repeated script cannot buy more checks or justify escalation', async () => {
  const f = fixture(),
    write = f.io.write
  f.io.write = async (...args) => ({ ...(await write(...args)), proof: 'exact h' })
  const r = await f.run()
  assert.equal(r.status, 'stalled')
  assert.equal(f.sources.length, 1)
  assert(r.calls <= 4)
})

test('M1 spending beyond the first checkpoint needs measurable progress', async () => {
  for (const advance of [false, true]) {
    const f = fixture(),
      previous = f.io.write
    const resets: boolean[] = []
    let thread = 0
    f.io.write = async (prompt, reset) => {
      if (reset) thread++
      resets.push(reset)
      const a = await previous(prompt, reset)
      const i = resets.length
      return { ...a, thread: 'session-' + thread, proof: i === 6 ? 'rfl' : 'exact missing' + i }
    }
    f.io.diagnose = async () => ({
      signatures: [],
      progress:
        advance && resets.length === 4
          ? { steps: 2, total: 3, facts: 1, reduced: 0, goals: 1, gap: null }
          : null,
    })
    const r = await f.run()
    assert.equal(r.status, advance ? 'verified' : 'stalled')
    assert.equal(r.tokens, advance ? 120000 : 100000)
    assert.deepEqual(resets.slice(0, 4), [true, false, false, true])
    assert.deepEqual(reconstruct(f.db), r)
  }
})
test('M1 a malformed proposal gets a bounded reason, never appears in feedback and cannot earn credit', async () => {
  const f = fixture(),
    write = f.io.write
  f.io.write = async (...args) => {
    const a = await write(...args)
    return f.prompts.length === 1 ? { ...a, proof: undefined, issue: 'leading_by' } : a
  }
  const r = await f.run()
  assert.equal(r.status, 'verified')
  assert.equal(r.calls, 2)
  assert.equal(f.sources.length, 2)
  assert.match(f.prompts[1], /leading_by/)
  assert(!f.prompts[1].includes('exact h'))
})
