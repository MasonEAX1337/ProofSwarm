import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { control, Guard } from '../server/forecast/guard.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { forecastAt, scopeFor } from '../server/forecast/profile.ts'
import { createRun } from '../server/runner.ts'
import { generatedSource } from '../server/proofs.ts'
import { inspectOfficial } from '../server/mathlib.ts'
import { packageAccepted } from '../server/evaluation.ts'
import { sha } from '../verifier/official/pins.ts'
import type { Attempt, Problem } from '../shared.ts'
import {
  buildReviewedProfile,
  reviewedRun,
  sealSplit,
  readSeal,
  saveSeal,
} from '../benchmarks/forecast/profile-builder.ts'

// Public checked wrapper only. The production CLI resolves direct targets from the pinned catalogue.
// This lower-level fixture tests evidence checks without a worker or private installation.
function target(): Problem {
  const r = createRun({
    problem: 'OeisA158110.a_0',
    policy: 'single',
    engine: 'proof',
    budget: 2,
    minutes: 3,
    agents: 1,
  })
  return { ...r.target, official: { ...r.target.official!, reference: false } }
}
function experiment(success = false, p = target()) {
  const r = createRun({
    problem: target().id,
    policy: 'single',
    engine: 'proof',
    budget: 2,
    minutes: 3,
    agents: 1,
  })
  r.target = p
  r.problem = p.id
  r.model = 'pinned-test'
  r.created = 2000
  r.control = control(r, { tokenLimit: 50000, reserveTokens: 100 })
  let time = 2000
  const db = new BudgetLedger(':memory:', () => time)
  let replay = ''
  try {
    const guard = new Guard(r, db)
    const feedback = []
    for (let index = 1; index <= 2; index++) {
      const good = success && index === 2
      const a: Attempt = {
        index,
        stage: 'goal',
        branch: 0,
        started: time,
        tactic: good ? 'simp' : 'skip',
        state: good ? 'verified' : 'pruned',
        verifier: 'mathlib',
        tokens: 120,
        cached: 10,
        output: 12,
        checking: time + 300,
        ended: time + 500,
        log: 'unsolved goals',
      }
      guard.plan(feedback, 1, false, { branches: [0] })
      a.code = generatedSource(r, a)
      if (good) {
        const check = inspectOfficial(p, a.code, 0, {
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
          imports: p.official!.module,
          target: p.official!.target,
        })
        a.receipt = check.receipt
        a.log = check.log
        const item = packageAccepted(r.problem, a.code, a.receipt)
        replay = JSON.stringify({
          problem: r.problem,
          sha256: sha(a.code),
          receipt: a.receipt,
          certificate: sha(JSON.stringify(item, null, 2) + '\n'),
          started: 3100,
          ended: 3200,
          revision: 'a'.repeat(40),
          docker: 'sha256:' + 'b'.repeat(64),
        })
      }
      r.attempts.push(a)
      feedback.push({ key: a.stage, script: a.tactic!, diagnostic: a.log!, success: good })
      time += 500
      guard.settle(
        [
          {
            tokens: 120,
            evidence: {
              index,
              role: a.stage,
              state: a.state,
              started: a.started,
              ended: a.ended,
              checking: a.checking,
              code: sha(a.code),
              diagnostic: sha(a.log!),
              receipt: a.receipt && sha(JSON.stringify(a.receipt)),
              cached: 10,
              output: 12,
            },
          },
        ],
        good,
      )
    }
    r.status = success ? 'Verified' : 'Exhausted'
    return {
      run: r,
      target: p,
      events: db.events(r.control.campaign),
      replay: () => replay,
      family: sha('f'),
      split: 'development' as const,
      sealed: 1000,
      now: 4000,
    }
  } finally {
    db.close()
  }
}

test('T15 a split is sealed before collection, disjoint from all previously seen families and tamper-evident', (t) => {
  const tmp = mkdtempSync(join(tmpdir(), 'forecast-profile-'))
  t.after(() => rmSync(tmp, { recursive: true, force: true }))
  const p = target()
  const q = {
    ...p,
    id: 'Another.b',
    source: 'Another',
    goal: 'theorem b : 1 = 1',
    official: { ...p.official!, module: 'FormalConjectures.Another' },
  }
  const alias = {
    ...q,
    id: 'Alias.b',
    source: 'Alias',
    official: { ...q.official, module: 'FormalConjectures.Alias' },
  }
  const spec = { development: [p.id], holdout: [q.id], expires: 8000 }
  const inputs = [p, q, alias]
  const seal = sealSplit(spec, inputs, [], 1000)
  assert.throws(() => sealSplit({ ...spec, development: [alias.id] }, inputs, [], 1000), /family/)
  assert.throws(() => sealSplit(spec, inputs, [alias.id], 1000), /exposed/)
  assert.throws(() => sealSplit({ ...spec, prior: [alias.id] }, inputs, [], 1000), /exposed/)
  assert.throws(() => sealSplit(spec, inputs, [], 9000))
  const { digest, file } = saveSeal(tmp, seal)
  assert.deepEqual(readSeal(tmp, digest, 2000), seal)
  assert.throws(() => readSeal(tmp, digest, 9000))
  assert.throws(() => saveSeal(tmp, seal))
  writeFileSync(file, readFileSync(file, 'utf8') + ' ')
  assert.throws(() => readSeal(tmp, digest, 2000))
})

test('T15 the exact dashboard scope, remaining cost and features survive both decision boundaries', () => {
  const test = experiment()
  const all = reviewedRun(test).rows
  const rows = all.filter((r) => r.horizon === 2)
  assert.deepEqual(
    all
      .filter((r) => r.horizon === 1)
      .map((r) => [r.boundary, r.solved, r.calls, r.tokens, r.seconds]),
    [[0, false, 1, 120, 0.5]],
  )
  assert.equal(rows.length, 2)
  const c = test.run.control!
  assert.equal(rows[0].scope, scopeFor(c))
  assert.deepEqual(rows[0].features, forecastAt(test.target, c, [], 0, 0).features)
  assert.deepEqual(
    rows[1].features,
    forecastAt(
      test.target,
      c,
      [{ key: 'goal', script: 'skip', diagnostic: 'unsolved goals', success: false }],
      0.5,
      120,
    ).features,
  )
  assert.deepEqual(
    rows.map((r) => [r.calls, r.tokens, r.seconds, r.solved]),
    [
      [2, 240, 1, false],
      [1, 120, 0.5, false],
    ],
  )
  assert.equal(rows[1].cohort, test.target.field)
})
test('T04 a missing, stale or mismatched positive replay cannot be a success or a negative', () => {
  const test = experiment(true)
  const all = reviewedRun(test).rows
  const rows = all.filter((r) => r.horizon === 2)
  assert.deepEqual(
    all
      .filter((r) => r.horizon === 1)
      .map((r) => [r.boundary, r.solved, r.calls, r.tokens, r.seconds]),
    [[0, false, 1, 120, 0.5]],
  )
  assert.equal(rows.length, 2)
  assert.ok(rows.every((r) => r.solved))
  for (const replay of [
    () => '',
    () => JSON.stringify({ ...JSON.parse(test.replay()), started: 2000 }),
    () => JSON.stringify({ ...JSON.parse(test.replay()), sha256: sha('changed') }),
  ]) {
    assert.throws(() => reviewedRun({ ...test, replay }))
  }
})
test('T15 neither mutable snapshots nor incomplete, overridden or tampered ledgers create training examples', () => {
  const test = experiment()
  for (const change of [
    'status',
    'tokens',
    'diagnostic',
    'profile',
    'policy',
    'proof',
    'missing',
    'digest',
    'skip',
    'old',
  ]) {
    const { run, events } = experiment()
    if (change === 'status') run.status = 'Stopped'
    if (change === 'tokens') run.attempts[0].tokens = 45
    if (change === 'diagnostic') run.attempts[0].log = 'different failures'
    if (change === 'profile') run.control!.mode = 'guarded'
    if (change === 'policy') run.policy = 'adaptive'
    if (change === 'proof') run.attempts[0].tactic = 'simp'
    if (change === 'missing') events.pop()
    if (change === 'digest') events[0].digest = sha('changed')
    if (change === 'skip') {
      events.splice(2)
      run.attempts.pop()
    }
    if (change === 'old') delete run.control
    assert.throws(() => reviewedRun({ ...test, run, events }), change)
  }
})

test('T15 reads only copied WAL databases, skips missing replays and produces a dated digest-bound artifact after review', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'profile-builder-'))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  mkdirSync(join(root, 'forecast'))
  mkdirSync(join(root, 'review'))
  const p = target()
  const q = {
    ...p,
    id: 'Other.b',
    source: 'Other',
    goal: 'theorem b : 1 = 1',
    official: { ...p.official!, module: 'FormalConjectures.Other' },
  }
  const seal = sealSplit({ development: [p.id], holdout: [q.id], expires: 8000 }, [p, q], [], 1000)
  const db = new DatabaseSync(join(root, 'research.sqlite'))
  const ledger = new BudgetLedger(join(root, 'forecast/dashboard.sqlite'))
  t.after(() => {
    db.close()
    ledger.close()
  })
  db.exec(
    'PRAGMA journal_mode=WAL; CREATE TABLE runs (id TEXT PRIMARY KEY,snapshot TEXT,saved INTEGER)',
  )
  const win = experiment(true)
  for (const { run, events } of [win, experiment(false, q)]) {
    db.prepare('INSERT INTO runs VALUES(?,?,?)').run(run.id, JSON.stringify(run), 3500)
    for (const { digest, ...entry } of events) {
      ledger.db
        .prepare('INSERT INTO events(campaign,body,hash) VALUES(?,?,?)')
        .run(run.control!.campaign, JSON.stringify(entry), digest)
    }
  }
  // The fixture intentionally lacks a real solver. Production collection must reject it.
  assert.equal(
    buildReviewedProfile(root, seal, [p, q], 4000).manifest.decisions[0].reason,
    'unbound_worker',
  )
  const build = () => buildReviewedProfile(root, seal, [p, q], 4000, false)
  const hashes = () =>
    [
      'research.sqlite',
      'research.sqlite-wal',
      'research.sqlite-shm',
      'forecast/dashboard.sqlite',
    ].map((f) => sha(readFileSync(join(root, f))))
  const before = hashes()
  const missing = build()
  assert.equal(missing.manifest.decisions[0].reason, 'missing_replay')
  assert.equal(missing.pending.length, 1)
  assert.deepEqual(
    missing.artifact.rows.map((r) => r.solved),
    [false, false, false],
  )
  writeFileSync(join(root, 'review', missing.pending[0].sha256 + '.recheck.json'), win.replay())
  const after = build()
  assert.ok(after.manifest.decisions.every((d) => !d.reason))
  assert.deepEqual(
    after.artifact.rows.map((r) => r.split),
    ['development', 'development', 'development', 'holdout', 'holdout', 'holdout'],
  )
  assert.equal(after.manifest.profile, sha(JSON.stringify(after.artifact, null, 2) + '\n'))
  assert.equal(after.manifest.created, 4000)
  assert.deepEqual(after, build())
  assert.deepEqual(before, hashes())
  db.prepare("UPDATE runs SET snapshot='{}' WHERE id=?").run(win.run.id)
  assert.equal(build().manifest.decisions[0].reason, 'wrong_run')
})

test('T08 prefix horizons respect the original budget and exclude unfinished waves', async () => {
  const { reachable } = await import('../server/forecast/profile.ts')
  assert.deepEqual(reachable(6, 1), [1, 3, 6])
  assert.deepEqual(reachable(6, 3), [3, 6])
  assert.deepEqual(reachable(5, 2, 2), [5])
  assert.deepEqual(reachable(6, 1, 6), [])
})

test('T14 training requires an explicit solver and immutable worker image, with drift detection before reservation', async () => {
  const { collectionScope } = await import('../server/forecast/guard.ts')
  const worker = { cli: 'test-cli', image: 'sha256:' + 'a'.repeat(64) }
  assert.throws(() => collectionScope('Codex default', 'medium', worker))
  assert.throws(() => collectionScope('model', 'cli-default', worker))
  assert.throws(() => collectionScope('model', 'low', { ...worker, image: 'latest' }))
  const pinned = collectionScope('model', 'medium', worker)
  assert.notDeepEqual(pinned, collectionScope('model', 'high', worker))
  assert.notDeepEqual(pinned, collectionScope('model', 'medium', { ...worker, cli: 'changed' }))
  const sample = experiment()
  assert.throws(() => reviewedRun({ ...sample, requirePinned: true }), /unbound_worker/)
})
