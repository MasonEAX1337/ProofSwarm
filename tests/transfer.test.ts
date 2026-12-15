import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { hash, type Candidate } from '../server/campaign/manifest.ts'
import { formatSchema } from '../benchmarks/minif2f/threads.ts'
import { classifySubmission } from '../server/proofs.ts'
import * as evidence from '../server/campaign/transfer-evidence.ts'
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
test('T17 reconstruct scoped definitions and their transitive abbreviations in isolation', () => {
  const text = [
    'open Filter Real',
    'namespace Example',
    'abbrev σ := fun (x : ℕ) => x + 1',
    'abbrev ignored := sorry',
    'def increment (n : ℕ) : ℕ := σ n',
    'def claim : Prop := ∀ᶠ n in atTop, increment n > n',
    'theorem external : True := by trivial',
  ].join('\n')
  const { context, checks } = definitions('Example', ['claim'], text)
  assert(context.startsWith('open Filter Real\nnamespace Example\nabbrev σ'))
  assert(!/external|trivial|sorry|ignored/.test(context + checks))
  assert(checks.startsWith('section\nopen Filter Real\nnamespace ProofSwarmDefinitions\n'))
  for (const name of ['σ', 'increment', 'claim'])
    assert(checks.includes('@ProofSwarmDefinitions.' + name + ' = @Example.' + name + ' := by rfl'))
  assert(checks.endsWith('\nend'))
  for (const unsafe of [
    'sorry',
    'by decide',
    'answer',
    'fun n => n\n  #eval 42',
    'fun n => n\n  open Bad',
    'fun n => n\n  end Example',
  ])
    assert.throws(() =>
      definitions('Example', ['claim'], text.replace('fun (x : ℕ) => x + 1', unsafe)),
    )
  const untrusted = text.replace('open Filter Real', 'open UnknownNS')
  const safe = definitions('Example', ['claim'], untrusted)
  assert(!/UnknownNS/.test(safe.context + safe.checks))
  assert.throws(() => definitions('Example', ['claim'], text.replace('abbrev ignored', 'abbrev σ')))
  assert.throws(() =>
    definitions(
      'ProofSwarmDefinitions',
      ['claim'],
      text.replace('namespace Example', 'namespace ProofSwarmDefinitions'),
    ),
  )
})
function fixture(packet = pack) {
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
  const run = () => runTransfer(db, packet, io)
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

test('T17 bind tactic-only generation to both new prompts without changing legacy reservations', async () => {
  const legacy = fixture()
  await legacy.run()
  const h = fixture({ ...pack, format: 'tactics' })
  const r = await h.run()
  assert.equal(r.status, 'transfer_verified')
  const schema = formatSchema('tactics')
  const pattern = new RegExp((schema.properties.proof as { pattern: string }).pattern)
  for (const proof of ['by', ' by exact h', 'by\n  trivial', '\n\tby exact h', 'by;', '  '])
    assert(!pattern.test(proof), proof)
  for (const proof of [
    'by_cases h : P',
    'by_contra h',
    'exact ⟨h, by decide⟩',
    '  rfl',
    'bound',
    '· exact h',
    'simp\n  [h]',
  ])
    assert(pattern.test(proof), proof)
  for (const i of [0, 1]) {
    assert.match(h.prompts[i], /after := by.*[Oo]mit the leading by/)
    assert(!legacy.prompts[i].includes('after := by'))
    assert.notEqual(r.answers[i].promptHash, inspectTransfer(legacy.db).answers[i].promptHash)
  }
  for (const row of h.db.events(key))
    if (row.kind === 'reserve') {
      assert.equal(row.request.context?.format, 'tactics')
      assert.equal(row.request.context?.schemaHash, hash(schema))
    }
  assert.deepEqual(inspectTransfer(h.db), r)
})
test('T17 a format failure identifies the writer, cannot leak text or count as Lean evidence', async () => {
  const failure = classifySubmission(JSON.stringify({ proof: 'by exact secret', note: '' }), true)
  assert(!failure.ok && failure.reason === 'leading_by')
  for (const slot of [1, 2]) {
    const h = fixture(),
      normal = h.io.write
    h.io.write = async (...args) =>
      args[0].slot === slot
        ? { tokens: 200, error: 'format', issue: failure.reason }
        : normal(...args)
    const r = await h.run()
    assert.equal(r.status, 'invalid_run')
    assert.equal(r.calls, slot)
    assert.equal(r.tokens, slot === 1 ? 200 : 300)
    assert.equal(r.credit, false)
    assert.equal(r.verified, false)
    assert.deepEqual(h.checks, slot === 1 ? [] : ['helper'])
    assert.deepEqual(evidence.formatFailure(r), {
      role: slot === 1 ? 'helper' : 'consumer',
      reason: 'leading_by',
    })
    assert(!JSON.stringify(h.db.events(key)).includes('secret'))
    assert.deepEqual(inspectTransfer(h.db), r)
    await assert.rejects(h.run())
    r.answers.at(-1)!.issue = 'secret'
    assert.equal(evidence.formatFailure(r)?.reason, 'unclassified')
  }
})
