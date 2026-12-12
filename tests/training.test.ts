import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { trainingEvidence, reconcile } from '../benchmarks/team/training.ts'
import { freeze, inspectSnapshot } from '../benchmarks/team/memory.ts'
import { type TrainingRow } from '../benchmarks/team/panel.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import { helperWorkerHash } from '../server/mathlib.ts'
import { Knowledge } from '../server/knowledge.ts'
import type { Lemma } from '../server/lemmas.ts'
import { teamSearch } from '../server/team.ts'
import { createRun } from '../server/runner.ts'

test('training audit preserves an empty library and rejects an incomplete or cold run', async () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'proofswarm-training-'))
  const path = resolve(dir, 'training.sqlite')
  const memory = new Knowledge(path)
  const row: TrainingRow = {
    repetition: 0,
    condition: 'adaptive',
    config: {
      name: 'training-a',
      memory: 'training',
      arm: 'adaptive',
      problem: 'OeisA158110.a_0',
      tokenLimit: 200,
      model: 'fixture',
      effort: 'medium',
      minutes: 15,
      budget: 4,
      definitions: '',
    },
  }
  const c = row.config
  const raw = JSON.stringify(c)
  const events: object[] = [
    { config: sha(raw), pins: versions, revision: 'fixture', docker: 'offline', cli: 'fixture' },
  ]
  try {
    const run = createRun({
      problem: c.problem,
      policy: 'adaptive',
      agents: 3,
      budget: c.budget,
      engine: 'proof',
      minutes: c.minutes,
    })
    await teamSearch(
      run,
      {
        arm: c.arm,
        settings: { model: c.model, effort: c.effort },
        tokenLimit: c.tokenLimit,
        definitions: '',
      },
      {
        memory,
        append: (e) => events.push(e),
        propose: async () => ({ metadata: { tokens: 12, cached: 2, output: 3 }, response: '{}' }),
        prove: async () => assert.fail('Unexpected checker'),
        finish: async () => assert.fail('Unexpected checker'),
      },
    )
    const data = events.map((e) => JSON.stringify(e)).join('\n')
    const inspect = (journal: string) =>
      trainingEvidence([row], (name) => (name.endsWith('.jsonl') ? journal : raw))
    const result = inspect(data)
    assert.equal(result.results[0].tokens, 48)
    assert.ok(result.results[0].restoreMs! >= 0)
    assert.throws(
      () =>
        inspect(
          data.replace(
            /"type":"restored","library":\[\],"ended":\d+/,
            '"type":"restored","library":[],"ended":0',
          ),
        ),
      /retrieval timing/,
    )
    assert.deepEqual(result.journals, [sha(data)])
    assert.deepEqual(result.helpers, [])
    reconcile(path, result.helpers, result.applications)
    assert.throws(() => inspect(data.replace('"cold":false', '"cold":true')))
    assert.throws(() => inspect(data.slice(0, data.lastIndexOf('\n'))))
    await assert.rejects(freeze(dir, 'training', 'empty'), /Empty/)
  } finally {
    memory.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('reconcile the exact training facts and application labels, including a WAL snapshot', async () => {
  const dir = mkdtempSync(resolve(tmpdir(), 'proofswarm-binding-'))
  const path = resolve(dir, 'training.sqlite')
  new Knowledge(path).close()
  const db = new DatabaseSync(path)
  const h = { id: 'sample', origin: 'training-target', module: 'module', proof: 'example' } as Lemma
  const usage = { id: h.id, run: 'training', slot: 4, target: h.origin, required: 1 }
  const env = sha(JSON.stringify([versions, helperWorkerHash]))
  try {
    db.exec('PRAGMA journal_mode=WAL')
    db.prepare('INSERT INTO lemmas VALUES(?,?,?,?,?,?)').run(
      h.id,
      env,
      h.module,
      h.origin,
      0,
      JSON.stringify(h),
    )
    db.prepare('INSERT INTO applications VALUES(?,?,?,?,?,?)').run(
      env,
      h.id,
      usage.run,
      usage.slot,
      usage.target,
      usage.required,
    )
    reconcile(path, [h], [usage])
    const frozen = await freeze(dir, 'training', 'baseline')
    inspectSnapshot(dir, frozen, (file) => reconcile(file, [h], [usage]))
    assert.throws(() => reconcile(path, [], [usage]))
    assert.throws(() => reconcile(path, [h], []))
    assert.throws(() => reconcile(path, [h], [{ ...usage, required: 0 }]))
    assert.throws(() => reconcile(path, [{ ...h, proof: 'different' }], [usage]))
    db.exec('DELETE FROM applications')
    assert.throws(() => reconcile(path, [h], [usage]))
    inspectSnapshot(dir, frozen, (file) => reconcile(file, [h], [usage]))
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
