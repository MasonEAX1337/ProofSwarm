// Audit the four-pair design offline. No model calls or writes to a training database.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import { z } from 'zod'
import { sha, versions } from '../../verifier/official/pins.ts'
import { helperWorkerHash } from '../../server/mathlib.ts'
import { byId } from '../../server/official.ts'
import { directModule, type Lemma } from '../../server/lemmas.ts'
import { audit, panelSpec, type TrainingRow } from './panel.ts'
import { localName, freeze, inspectSnapshot } from './memory.ts'

const protocol = z
  .object({
    candidates: z.string().regex(/^[0-9a-f]{64}$/),
    snapshotName: localName,
    moduleFallback: z.literal(true).optional(),
    evaluation: panelSpec.omit({ snapshot: true }),
    training: z
      .array(
        panelSpec.omit({ seed: true, targets: true, snapshot: true }).extend({
          memory: localName,
          arm: z.literal('adaptive'),
          problem: z.string(),
          definitions: z.string().max(6000),
        }),
      )
      .min(1),
  })
  .strict()

export function trainingDesign(input: unknown, candidates: string) {
  const p = protocol.parse(input)
  assert.equal(p.candidates, sha(candidates))
  const pairs = JSON.parse(candidates).memory
  const n = p.training.length
  assert.equal(n, pairs.length)
  assert.equal(p.evaluation.targets.length, n)
  const ids = new Set<string>()
  const modules = new Set<string>()
  const names = new Set<string>()
  const rows: TrainingRow[] = p.training.map((c, i) => {
    assert.equal(c.memory, p.training[0].memory)
    names.add(c.name)
    const evaluation = p.evaluation.targets[i]
    for (const [row, source] of [
      [c, pairs[i].training],
      [evaluation, pairs[i].evaluation],
    ]) {
      ids.add(row.problem)
      assert.equal(row.problem, source.item.id)
      assert.equal(row.definitions, source.packet.definitions)
      const target = byId(row.problem)
      assert.ok(target?.official && !target.official.reference)
      assert.equal(directModule(target), source.item.module)
    }
    assert.equal(pairs[i].training.item.module, pairs[i].evaluation.item.module)
    modules.add(pairs[i].training.item.module)
    for (const k of ['model', 'effort', 'minutes', 'budget', 'tokenLimit'] as const)
      assert.equal(c[k], p.evaluation[k])
    return { condition: 'adaptive', repetition: 0, config: c }
  })
  assert.equal(names.size, n)
  assert.equal(ids.size, n * 2, 'Training and evaluation declarations must be distinct')
  assert.equal(modules.size, n, 'Training starts with a fresh module for each pair')
  return {
    rows,
    memory: p.training[0].memory,
    snapshotName: p.snapshotName,
    moduleFallback: p.moduleFallback,
    evaluation: p.evaluation,
  }
}

type Application = { id: string; run: string; slot: number; target: string; required: number }
export function reconcile(path: string, helpers: Lemma[], applications: Application[]) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const env = sha(JSON.stringify([versions, helperWorkerHash]))
    const facts = db.prepare('SELECT * FROM lemmas').all()
    const byId = new Map(helpers.map((h) => [h.id, h]))
    assert.equal(byId.size, helpers.length, 'Repeated training helper')
    assert.equal(facts.length, helpers.length, 'Unexpected number of training helpers')
    for (const fact of facts) {
      assert.equal(fact.environment, env)
      const h = byId.get(String(fact.id))
      assert.ok(h, 'Foreign training helper')
      assert.equal(fact.origin, h.origin)
      assert.equal(fact.module, h.module)
      assert.deepEqual(JSON.parse(String(fact.payload)), h)
      byId.delete(h.id)
    }
    const usage = db.prepare('SELECT * FROM applications').all()
    const key = (r: Application) => JSON.stringify([r.id, r.run, r.slot, r.target, r.required])
    const actual = usage.map((row) => {
      assert.equal(row.environment, env)
      return key(row as Application)
    })
    assert.deepEqual(actual.sort(), applications.map(key).sort(), 'Changed training applications')
  } finally {
    db.close()
  }
}

export function trainingEvidence(rows: TrainingRow[], load: (name: string) => string) {
  const files = new Map(
    rows.map(({ config }) => {
      const file = config.name + '.jsonl'
      return [file, load(file)]
    }),
  )
  const results = audit(rows, (key) => files.get(key) ?? load(key))
  const helpers: Lemma[] = []
  const applications: Application[] = []
  const journals = rows.map(({ config }) => {
    const raw = files.get(config.name + '.jsonl')!
    const events = raw
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s))
    const run = events[1].run
    for (const { trial: t } of events.filter((e) => e.type === 'trial')) {
      if (t.lemma) helpers.push(t.lemma)
      if (t.final) {
        const reserve = events.find((e) => e.type === 'reserve' && e.slot === t.slot)
        for (const id of reserve.deps) {
          const required = t.final.ablations.some(
            (a: { id: string; required: boolean }) => a.id === id && a.required,
          )
          applications.push({
            id,
            run,
            slot: t.slot,
            target: config.problem,
            required: Number(required),
          })
        }
      }
    }
    return sha(raw)
  })
  return { results, journals, helpers, applications }
}

const dir = resolve('.data/team')
const file = (key: string) => resolve(dir, key)
const read = (key: string) => readFileSync(file(key), 'utf8')
const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n'

if (import.meta.main) {
  const [mode, raw, ...extra] = process.argv.slice(2)
  assert.ok(!extra.length && ['check', 'audit', 'freeze'].includes(mode))
  const name = localName.parse(raw)
  const input = read(name + '.design.json')
  const { rows, memory, snapshotName, evaluation, moduleFallback } = trainingDesign(
    JSON.parse(input),
    read(
      existsSync(file(name + '.candidates.json')) ? name + '.candidates.json' : 'candidates.json',
    ),
  )
  assert.equal(evaluation.name, name)
  if (mode === 'check') {
    console.log(
      'Matched training pairs',
      rows.length,
      'maximum training calls',
      rows.length * evaluation.budget,
    )
  } else {
    const { results, journals, helpers, applications } = trainingEvidence(rows, read)
    reconcile(file(memory + '.sqlite'), helpers, applications)
    const report = {
      design: sha(input),
      journals,
      results,
      facts: helpers.length,
      applications: applications.length,
    }
    console.log('Training checked', report.facts, 'helpers', report.applications, 'applications')
    if (mode === 'audit')
      writeFileSync(file(name + '.training.json'), json(report), { mode: 0o600, flag: 'wx' })
    else {
      assert.equal(read(name + '.training.json'), json(report), 'Training changed after review')
      assert.ok(helpers.length, 'No learned helpers to evaluate')
      assert.ok(!existsSync(file(name + '.panel.json')), 'Existing evaluation')
      const snapshot = {
        ...(await freeze(dir, memory, snapshotName)),
        ...(moduleFallback ? { moduleFallback } : {}),
      }
      inspectSnapshot(dir, snapshot, (path) => reconcile(path, helpers, applications))
      writeFileSync(file(name + '.panel.json'), json({ ...evaluation, snapshot }), {
        mode: 0o600,
        flag: 'wx',
      })
      console.log('Bound training snapshot', snapshot.sha256)
    }
  }
}
