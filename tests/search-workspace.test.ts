import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { Searches } from '../server/workspace/jobs.ts'
import { live } from '../server/workspace/service.ts'
import { sha } from '../verifier/official/pins.ts'
const item = { id: 'add_swap', proof: 'rfl' }
const plan = {
  strategy: 'search',
  calls: 2,
  tokens: 40000,
  seconds: 120,
  entries: [item],
  consent: true,
}
function harness(path = ':memory:') {
  let time = 10000
  const calls: string[] = [],
    checks: string[] = []
  const deps: typeof live = {
    worker: async (file) => {
      checks.push(file)
      const name = file.split('theorem ')[1].split(' ')[0]
      const ok = file.includes('exact Nat.add_comm a b')
      return {
        code: ok ? 0 : 1,
        out: JSON.stringify({
          fileName: 'Helper.lean',
          pos: { line: ok ? 7 : 4, column: ok ? 0 : 2 },
          severity: ok ? 'information' : 'error',
          data: ok ? "'" + name + "' does not depend on any axioms" : 'unsolved goals',
        }),
      }
    },
    find: async () => null,
    connected: async () => true,
    write: async (prompt) => {
      calls.push(prompt)
      return {
        response: JSON.stringify({
          proof: calls.length === 1 ? 'simp only []' : 'exact Nat.add_comm a b',
          note: '',
        }),
        metadata: { tokens: 150, cached: 0, output: 22 },
      }
    },
  }
  const open = () => new Searches(new BudgetLedger(path, () => time), deps)
  return { deps, jobs: open(), opens: open, calls, checks, advance: (n: number) => (time += n) }
}
test('pause, restart and resume preserve charges, feedback, wall clock and the exact verified bytes', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ps-ledger-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const h = harness(join(dir, 'db'))
  const id = h.jobs.create(plan)
  const write = h.deps.write
  h.deps.write = async (...args) => {
    h.jobs.control(id, 'pause')
    h.advance(2000)
    return write(...args)
  }
  await h.jobs.drive(id)
  const paused = h.jobs.read(id)
  assert.equal(paused.job.state, 'paused')
  assert.deepEqual(paused.remaining, { calls: 1, tokens: 39850, seconds: 118 })
  assert.equal(paused.action?.kind, 'alternative')
  h.jobs.ledger.close()
  h.advance(3000)
  const next = h.opens()
  h.deps.write = write
  assert.deepEqual(next.read(id).remaining, { calls: 1, tokens: 39850, seconds: 115 })
  await next.drive(id)
  const report = next.read(id)
  assert.equal(report.job.state, 'verified')
  assert.deepEqual(report.remaining, { calls: 0, tokens: 39700, seconds: 115 })
  assert.equal(report.tokens, 300)
  assert.equal(report.receipts.length, 4)
  assert.equal(report.job.items[0].verified?.sha256, sha(h.checks.at(-1)!))
  assert.equal(h.checks.at(-1), h.checks.at(-2))
  assert.match(h.calls[1], /simp only/)
  await assert.rejects(next.drive(id))
  next.ledger.close()
})
test('declined spending, exhausted calls, token overrun, unknown usage and timeout fail closed', async () => {
  const h = harness()
  assert.throws(() => h.jobs.create({ ...plan, consent: false }))
  assert.throws(() => h.jobs.create({ ...plan, entries: [item, item] }))
  const id = h.jobs.create({ ...plan, calls: 1 })
  await h.jobs.drive(id)
  assert.equal(h.jobs.read(id).job.state, 'exhausted')
  assert.equal(h.calls.length, 1)
  for (const tokens of [41000, null]) {
    const j = h.jobs.create(plan)
    h.deps.write = async () => ({
      response: '{}',
      metadata: tokens ? { tokens, cached: 0, output: 1 } : {},
    })
    await h.jobs.drive(j)
    const r = h.jobs.read(j)
    assert.equal(r.job.state, 'blocked')
    assert.equal(r.tokens, tokens)
    assert.equal(r.calls, 1)
    assert(!r.job.items[0].verified)
  }
  const exp = h.jobs.create(plan)
  h.advance(121000)
  assert.equal(h.jobs.read(exp).job.state, 'exhausted')
  await assert.rejects(h.jobs.drive(exp))
})
test('a process lost after reservation can never replay the call or advertise zero tokens', async () => {
  const h = harness()
  const id = h.jobs.create(plan)
  let observed = false
  h.deps.write = async () => {
    const other = new Searches(h.jobs.ledger, h.deps)
    const saved = other.read(id)
    observed = saved.job.state === 'blocked' && saved.calls === 1 && saved.tokens === null
    return { response: '{}', metadata: {} }
  }
  await h.jobs.drive(id)
  assert(observed)
})
test('local-only success and exhaustion require neither login nor model', async () => {
  const h = harness()
  h.deps.connected = async () => {
    throw Error('unexpected login')
  }
  for (const proof of ['rfl', 'exact Nat.add_comm a b']) {
    const id = h.jobs.create({
      ...plan,
      strategy: 'local',
      consent: false,
      entries: [{ ...item, proof }],
      calls: 0,
      tokens: 0,
    })
    await h.jobs.drive(id)
    const report = h.jobs.read(id)
    assert.equal(report.job.state, proof === 'rfl' ? 'exhausted' : 'verified')
    assert.equal(report.calls, 0)
    assert.equal(report.tokens, 0)
  }
})
