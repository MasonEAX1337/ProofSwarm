import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { hash, type Candidate } from '../server/campaign/manifest.ts'
import { symbolFor } from '../server/lemmas.ts'
import { definitions, firstCandidate, type Packet } from '../server/campaign/transfer-input.ts'
import {
  runTransfer,
  inspectTransfer,
  type Bridge,
  consent,
  key,
} from '../server/campaign/transfer.ts'

const target: Candidate = {
  id: 'Example.q',
  family: 'f1',
  statement: 'theorem q : 1 < 2 ∧ 3 < 4',
  module: 'FormalConjectures.Test.Example',
  cohort: 'Known',
  statementHash: 's1',
  priority: 'p1',
  split: true,
}
const pack: Packet = {
  target,
  qualified: '1 < 2 ∧ 3 < 4',
  helper: '1 < 2',
  context: '',
  identity: 'fixture',
  parent: 'c1',
  screen: 'gate',
  inventory: 'pool',
  environment: { model: 'stub', revision: 'fixture', cli: 'fixture', image: 'fixture' },
  policy: 'fixture',
}
test('T17 freeze the first passing family, reject a missing or previously exposed winner', () => {
  const pool = [
    { ...target, family: 'old', id: 'Previous' },
    { ...target, family: 'a', id: 'A' },
    target,
    { ...target, family: 'b', id: 'B' },
  ]
  const rows = pool
    .slice(1)
    .map((c) => ({ family: c.family, id: c.id, ok: c !== pool[1], fault: false }))
  assert.equal(firstCandidate(pool, rows, 'old').id, target.id)
  assert.throws(() => firstCandidate(pool, rows.slice(1), 'old'))
  assert.throws(() => firstCandidate(pool, rows.reverse(), 'old'))
  assert.throws(() => firstCandidate(pool, rows.reverse(), target.family))
})
test('T17 send only the referenced definition closure, reject answer-bearing and ambiguous bodies', () => {
  const text = [
    'namespace Example',
    'def used (n : ℕ) : Prop :=',
    '  n = n',
    'def claim : Prop := used 3',
    'def ignored := sorry',
    'theorem leak : True := by trivial',
  ].join('\n')
  const result = definitions('Example', ['claim'], text)
  assert(result.context.includes('used 3') && !/ignored|sorry|leak|trivial/.test(result.context))
  assert(result.checks.includes('Example.claim'))
  for (const bad of [
    'sorry',
    'by trivial',
    'answer',
    '#eval 1',
    'unsafe stuff',
    'True -- notes',
    'True /- answer -/',
  ])
    assert.throws(() => definitions('Example', ['claim'], text.replace('used 3', bad)))
  assert.throws(() => definitions('Example', ['claim'], text + '\ndef claim : Prop := False'))
})
function fixture() {
  let now = 100
  const db = new BudgetLedger(':memory:', () => now)
  const prompts: string[] = []
  const checks: string[] = []
  const io: Bridge = {
    async preflight() {
      return { ok: true, receipt: 'fixture' }
    },
    async write(task) {
      assert.equal(db.events(key).at(-1)!.kind, 'reserve')
      prompts.push(task.prompt)
      return {
        proof: task.slot === 1 ? 'decide' : 'exact ⟨' + symbolFor(pack.helper) + ', by decide⟩',
        tokens: 100,
        observedModel: 'stub',
        observedEffort: 'medium',
        thread: 't' + task.slot,
        turn: 'x' + task.slot,
      }
    },
    async verify(job, helpers) {
      checks.push(job.role)
      const deleted = job.role === 'delete'
      return {
        ok: !deleted,
        code: helpers.length ? 'with helper\n' + job.proof : job.proof,
        log: deleted ? 'unknown identifier ' + symbolFor(pack.helper) : 'ok',
        worker: crypto.randomUUID(),
        receipt:
          job.key === 'h1' ? { id: 'h', symbol: symbolFor(pack.helper), dependencies: [] } : null,
      }
    },
  }
  const run = () => runTransfer(db, pack, io)
  return { run, db, io, prompts, checks, advance: (ms: number) => (now += ms) }
}
test('T17 no live consent by default, no stale, extra or altered request', () => {
  const yes = { key, digest: hash(pack), live: true, acceptReportedMetering: true }
  consent(yes, pack)
  for (const x of [
    {},
    { ...yes, live: false },
    { ...yes, digest: 'wrong' },
    { ...yes, proof: 'sorry' },
    { ...yes, acceptReportedMetering: false },
  ])
    assert.throws(() => consent(x, pack))
})
test('T17 verified helper unlocks a different writer, exact replay and selective deletion', async () => {
  const h = fixture()
  const r = await h.run()
  assert.equal(r.status, 'transfer_verified')
  assert.equal(r.credit, true)
  assert.equal(r.tokens, 200)
  assert.equal(r.calls, 2)
  assert.deepEqual(h.checks, ['helper', 'consumer', 'replay', 'delete'])
  assert(!h.prompts[0].includes(symbolFor(pack.helper)))
  assert(h.prompts[1].includes(symbolFor(pack.helper)))
  assert.deepEqual(inspectTransfer(h.db), r)
  await assert.rejects(h.run())
  assert.equal(h.prompts.length, 2)
})
test('T17 stop before inference on a bad preflight, insufficient reserve or concurrent claim', async () => {
  for (const elapsed of [0, 270001]) {
    const h = fixture()
    h.io.preflight = async () => {
      h.advance(elapsed)
      return { ok: !!elapsed, receipt: 'x' }
    }
    const r = await h.run()
    assert.equal(r.calls, 0)
    assert.equal(r.credit, false)
  }
  const h = fixture()
  const one = h.run()
  await assert.rejects(h.run())
  await one
  assert.equal(h.prompts.length, 2)
})
test('T17 a rejected helper ends the campaign after one charge with no second writer', async () => {
  const h = fixture(),
    verify = h.io.verify
  h.io.verify = async (...args) => ({
    ...(await verify(...args)),
    ok: false,
    log: 'unsolved goals',
    receipt: null,
  })
  const r = await h.run()
  assert.equal(r.status, 'helper_rejected')
  assert.equal(r.calls, 1)
  assert.equal(r.tokens, 100)
  assert.equal(r.credit, false)
  assert.deepEqual(h.checks, ['helper'])
})
test('T17 never continue past missing usage, exhausted tokens, drift, time, malformed output or verifier fault', async () => {
  for (const fault of [
    'meter',
    'provider',
    'overshoot',
    'reserve',
    'settings',
    'format',
    'late',
    'worker',
  ]) {
    const h = fixture(),
      write = h.io.write
    h.io.write = async (...args) => {
      const a = await write(...args)
      if (fault === 'provider') throw Error('fault')
      if (fault === 'late') h.advance(600000)
      if (fault === 'format') return { tokens: 100, error: 'format' }
      return {
        ...a,
        observedModel: fault === 'settings' ? 'drift' : 'stub',
        tokens:
          fault === 'meter'
            ? null
            : fault === 'overshoot'
              ? 41000
              : fault === 'reserve'
                ? 20001
                : 100,
      }
    }
    if (fault === 'worker')
      h.io.verify = async () => {
        throw Error('worker')
      }
    const r = await h.run()
    assert.equal(r.calls, 1)
    assert.equal(r.credit, false)
    assert.equal(
      r.tokens,
      ['meter', 'provider'].includes(fault)
        ? null
        : fault === 'overshoot'
          ? 41000
          : fault === 'reserve'
            ? 20001
            : 100,
    )
    assert.notEqual(r.status, 'helper_rejected')
  }
})
test('T17 original failure, wrong deletion, wrong replay, same writer, ignored helper and late result cannot earn credit', async () => {
  for (const fault of ['consumer', 'replay', 'deletion', 'ignored', 'same', 'late']) {
    const h = fixture(),
      verify = h.io.verify,
      write = h.io.write
    h.io.write = async (...args) => {
      const a = await write(...args)
      return args[0].slot === 2
        ? {
            ...a,
            thread: fault === 'same' ? 't1' : a.thread,
            proof: fault === 'ignored' ? 'decide' : a.proof,
          }
        : a
    }
    h.io.verify = async (...args) => {
      const v = await verify(...args)
      if (fault === 'late' && args[0].role === 'delete') h.advance(1200001)
      if (fault === 'consumer' && args[0].role === 'consumer')
        return { ...v, ok: false, log: 'unsolved goals' }
      if (fault === 'replay' && args[0].role === 'replay') return { ...v, code: 'other' }
      if (fault === 'deletion' && args[0].role === 'delete')
        return { ...v, log: 'unexpected syntax' }
      return v
    }
    const r = await h.run()
    assert.equal(r.calls, 2)
    assert.equal(r.credit, false, fault)
    if (fault === 'consumer') assert.deepEqual(h.checks, ['helper', 'consumer'])
  }
})
