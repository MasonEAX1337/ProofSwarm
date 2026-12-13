import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, readFileSync, readdirSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createRun } from '../server/runner.ts'
import { inspectOfficial } from '../server/mathlib.ts'
import { generatedSource } from '../server/proofs.ts'
import { packageAccepted } from '../server/evaluation.ts'
import { sha } from '../verifier/official/pins.ts'
import { design } from '../benchmarks/team/panel.ts'
import { inventory } from '../benchmarks/forecast/history.ts'
import { settle, replay, type Observation } from '../benchmarks/forecast/history-ledger.ts'

const slot = (index: number): Observation => ({
  index,
  wave: 1,
  role: 'goal',
  outcome: 'rejected',
  checked: true,
  started: 2000,
  ended: 12000,
  tokens: 100,
  cached: 20,
  output: 30,
  modelMs: 9000,
  checkerMs: 1000,
})
const run = { started: 1000, ended: 12000, budget: 2, minutes: 1, tokenLimit: 200 }

test('T04 replay pins bind the accepted script. Two complete receipts give one run and helpers give none', () => {
  const r = createRun({
    problem: 'OeisA158110.a_0',
    agents: 1,
    policy: 'single',
    engine: 'proof',
    budget: 1,
    minutes: 1,
  })
  const code = generatedSource(r, {
    index: 1,
    branch: 0,
    stage: 'goal',
    started: 0,
    state: 'active',
    tactic: 'simp',
  })
  const { receipt } = inspectOfficial(r.target, code, 0, {
    verdict: 'accepted',
    reason: 'fixture',
    log:
      'OMA guard: ok\nOMA_AUDIT_' +
      'a'.repeat(32) +
      "\n'OMA.solution' depends on axioms: [propext]",
    problem: r.problem,
    file: 'proofs/' + r.problem + '.lean',
    ok: true,
    errors: [],
    theorem: 'OMA.solution',
    imports: r.target.official!.module,
    target: r.target.official!.target,
  })
  const item = packageAccepted(r.problem, code, receipt)
  const review = {
    revision: 'a'.repeat(40),
    docker: 'sha256:' + 'b'.repeat(64),
    problem: r.problem,
    sha256: sha(code),
    certificate: sha(JSON.stringify(item, null, 2) + '\n'),
    started: 1,
    ended: 2,
    receipt,
  }
  const proof = replay(r.problem, code, receipt, JSON.stringify(review))
  assert.throws(() =>
    replay(
      r.problem,
      code,
      receipt,
      JSON.stringify({ ...review, receipt: { ...receipt, mathlib: 'bad' } }),
    ),
  )
  const wins = [1, 2].map((index) => ({ ...slot(index), outcome: 'accepted' as const, proof }))
  const verified = settle(run, wins)
  assert.equal(verified.verified, true)
  assert.equal(verified.finalChecks, 2)
  assert.equal(verified.firstProof, 1)
  assert.equal(verified.boundaries.length, 1)
  const helper = { ...slot(1), role: 'helper' as const, outcome: 'helper' as const }
  const partial = settle({ ...run, ended: null }, [
    helper,
    {
      ...slot(2),
      wave: 2,
      started: 13000,
      ended: null,
      outcome: 'pending',
      checked: false,
      tokens: null,
      cached: null,
      output: null,
      modelMs: null,
      checkerMs: null,
    },
  ])
  assert.equal(partial.helpers, 1)
  assert.equal(partial.verified, false)
  assert.equal(partial.interrupted, true)
  assert.deepEqual(
    partial.boundaries.map((b) => b.calls),
    [1],
  )
  assert.equal(partial.knownTokens, 100)
  assert.equal(partial.tokens, null)
  assert.throws(() => settle(run, [slot(1), slot(1)]))
  assert.throws(() => settle(run, [{ ...slot(1), outcome: 'accepted' }]))
})

test('T05 immutable wave snapshots separate setup, concurrent worker time, cached input, unknowns and overruns', () => {
  const full = settle(run, [slot(1), slot(2)])
  assert.equal(full.workerSeconds, 20)
  assert.equal(full.wallSeconds, 11)
  assert.equal(full.beforeFirstWorkerSeconds, 1)
  assert.equal(full.tokens, 200)
  assert.equal(full.cached, 40)
  assert.equal(full.observed, true)
  const gap = settle(run, [slot(1), { ...slot(2), tokens: null, cached: null, output: null }])
  assert.equal(gap.tokens, null)
  assert.equal(gap.knownTokens, 100)
  assert.equal(gap.observed, false)
  assert.equal(gap.boundaries.length, 0)
  assert.equal(settle({ ...run, tokenLimit: 150 }, [slot(1), slot(2)]).tokenOverrun, 50)
  const later = { ...slot(2), wave: 2, started: 12000, ended: 22000 }
  const a = settle({ ...run, ended: 22000 }, [slot(1), later])
  const b = settle({ ...run, ended: 22000 }, [slot(1), { ...later, tokens: 110 }])
  assert.deepEqual(a.boundaries[0], b.boundaries[0])
  assert.notEqual(a.boundaries[1].digest, b.boundaries[1].digest)
})

test('T01/T04 inventory is read-only on a WAL database. The dashboard copy of a smoke run costs nothing extra', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'forecast-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const empty = inventory(root)
  assert.deepEqual(empty.rows, [])
  assert.equal(empty.totals.assigned, 0)
  assert.ok(empty.reasons.length)
  assert.deepEqual(readdirSync(root), [])
  const db = new DatabaseSync(join(root, 'research.sqlite'))
  t.after(() => db.close())
  db.exec(
    'PRAGMA journal_mode=WAL;CREATE TABLE runs(id TEXT PRIMARY KEY,snapshot TEXT,saved INTEGER)',
  )
  const r = createRun({
    problem: 'PS105',
    agents: 1,
    policy: 'single',
    engine: 'proof',
    budget: 1,
    minutes: 1,
  })
  r.attempts.push({
    index: 1,
    branch: 0,
    stage: 'goal',
    state: 'verified',
    started: r.created,
    ended: r.created + 1500,
    tokens: 123,
    cached: 22,
    output: 11,
  })
  r.status = 'Verified'
  r.elapsed = 1500
  const insert = db.prepare('INSERT INTO runs VALUES(?,?,?)')
  insert.run(r.id, JSON.stringify(r), r.created + 1500)
  const dir = join(root, 'v0.3.1/live')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'run.json'), JSON.stringify(r))
  const hashes = () =>
    readdirSync(root)
      .filter((f) => f.startsWith('research'))
      .map((f) => [f, sha(readFileSync(join(root, f)))])
  const before = hashes()
  const result = inventory(root)
  assert.equal(result.totals.calls, 1)
  assert.equal(result.totals.knownTokens, 123)
  assert.equal(result.totals.verified, 0)
  assert.equal(result.totals.excluded, 1)
  assert.deepEqual(result.rows, [])
  assert.equal(inventory(root).digest, result.digest)
  assert.deepEqual(hashes(), before)
  insert.run('broken', '{', 0)
  assert.ok(inventory(root).totals.invalid > 0)
})

test('An interrupted diagnostics journal keeps paid work and reserved siblings outside every fitted row', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'forecast-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'v0.4')
  mkdirSync(dir)
  const events = [
    {
      type: 'start',
      approval: { model: 'test', effort: 'low', cli: 'test', manifest: sha('manifest') },
      inputs: { 'packets.json': sha('{}') },
      pins: {},
      docker: 'test',
      revision: 'test',
      writer: 'test',
    },
    {
      type: 'run',
      run: 'x',
      row: { target: 'PS105', policy: 'adaptive', agents: '3', budget: '6', minutes: '2' },
      started: 2000,
    },
    {
      type: 'reserve',
      run: 'x',
      wave: 1,
      slots: [1, 2, 3].map((index) => ({ index, started: 2001, inputHash: sha('in') })),
    },
    {
      type: 'slot',
      run: 'x',
      wave: 1,
      slot: {
        index: 1,
        result: 'malformed',
        modelStarted: 2001,
        modelEnded: 4000,
        ended: 4000,
        tokens: 100,
        cached: 10,
        output: 20,
      },
    },
    {
      type: 'proposal',
      run: 'x',
      wave: 1,
      slot: { index: 2, modelStarted: 4100, modelEnded: 6000, tokens: 65, cached: 10, output: 11 },
    },
  ]
  writeFileSync(join(dir, 'packets.json'), '{}')
  const file = join(dir, 'study.jsonl')
  const raw = events.map((e) => JSON.stringify(e)).join('\n') + '\n'
  writeFileSync(file, raw)
  const x = inventory(root)
  assert.equal(x.totals.calls, 2)
  assert.equal(x.totals.knownTokens, 165)
  assert.equal(x.totals.tokens, null)
  assert.equal(x.totals.reserved, 3)
  assert.equal(x.totals.interrupted, 1)
  assert.equal(x.ledger[0].wallLowerBoundSeconds, 4)
  assert.equal(x.totals.wallSeconds, null)
  assert.deepEqual(x.rows, [])
  assert.equal(readFileSync(file, 'utf8'), raw)
})

test('A team panel with a missing replay retains all the original charges and every unstarted assignment', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'forecast-team-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'team')
  mkdirSync(dir)
  const spec = {
    name: 'example',
    seed: 'fixture',
    model: 'test',
    effort: 'low',
    minutes: 1,
    budget: 6,
    tokenLimit: 1000,
    targets: [{ problem: 'PS105', definitions: '' }],
  }
  const plan = design(spec)
  const c = plan.rows[0].config
  writeFileSync(join(dir, 'example.panel.json'), JSON.stringify(spec))
  writeFileSync(join(dir, 'example.order.json'), JSON.stringify(plan, null, 2) + '\n')
  const raw = JSON.stringify(c)
  writeFileSync(join(dir, c.name + '.json'), raw)
  const events = [
    { pins: {}, config: sha(raw), docker: 'test', revision: 'test', cli: 'test' },
    { type: 'start', run: 'x', problem: c.problem, started: 2000 },
    { type: 'reserve', slot: 1, started: 2000, key: 'goal', role: 'Explorer' },
    { type: 'usage', slot: 1, metadata: { tokens: 150, cached: 40, output: 12 }, ended: 3000 },
    {
      type: 'trial',
      trial: {
        slot: 1,
        key: 'goal',
        role: 'Explorer',
        outcome: 'goal',
        proof: 'simp',
        final: { code: 'fake' },
        ended: 5000,
        tokens: 150,
      },
    },
    { type: 'end', ended: 5000, solved: true, tokens: 150 },
  ]
  writeFileSync(
    join(dir, c.name + '.jsonl'),
    events.map((e) => JSON.stringify(e)).join('\n') + '\n',
  )
  const x = inventory(root)
  assert.equal(x.totals.assigned, 10)
  assert.equal(x.totals.deferred, 9)
  assert.equal(x.totals.knownTokens, 150)
  assert.equal(x.totals.verified, 0)
  assert.equal(x.totals.calls, 1)
  assert.equal(x.totals.invalid, 1)
  assert.deepEqual(x.rows, [])
})
