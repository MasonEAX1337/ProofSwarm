// Shared by the live executor and the offline journal reader. No inference on import.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { z } from 'zod'
import { file, inputsFor } from './controls.mjs'
import { sha } from '../../verifier/official/pins.ts'
import { proofSchema } from '../../server/proofs.ts'
import { createRun } from '../../server/runner.ts'

const original = (name) => readFileSync(file(name), 'utf8')
export function schedule(stage) {
  const { read } = inputsFor(stage)
  const [header, ...lines] = read('schedule.csv').trim().split('\n')
  const columns = header.split(',')
  return lines
    .map((line, i) => ({
      row: i + 1,
      ...Object.fromEntries(line.split(',').map((v, j) => [columns[j], v])),
    }))
    .filter((row) => row.stage === (stage === 'revision' ? 'pilot' : stage))
    .map((row) => ({ ...row, stage }))
}
export function build(row) {
  const run = createRun({
    problem: row.target,
    policy: row.policy,
    agents: +row.agents,
    budget: +row.budget,
    minutes: +row.minutes,
    engine: row.engine,
  })
  assert.ok(run.target.official && !run.target.official.reference && !run.target.lemma)
  return run
}
export const hash = z.string().regex(/^[0-9a-f]{64}$/)
const permission = z
  .object({
    stage: z.enum(['pilot', 'revision', 'study']),
    manifest: hash,
    model: z.string().regex(/^[a-z0-9][a-z0-9.-]+$/),
    effort: z.enum(['low', 'medium', 'high']),
    cli: z.string().regex(/^codex-cli \d+\.\d+\.\d+$/),
    tokenLimit: z.number().int().positive(),
    pilotReview: hash.optional(),
    revisionReview: hash.optional(),
  })
  .strict()
export const revisionSchema = {
  ...proofSchema,
  properties: { ...proofSchema.properties, proof: { type: 'string', pattern: '\\S' } },
}

export const limits = Object.freeze({
  modelMs: 180000,
  checkerMs: 300000,
  runMs: 3600000,
  cpus: 2,
  memory: '4g',
  pids: 160,
})
export const checkerHash = () => sha(original('../../server/mathlib.ts'))
// An optional, pre-outcome amendment changes the writer and response schema
// together for every comparison arm. It cannot change the assigned problems.
export function proposalInputs(stage, amended = false) {
  const base = inputsFor(stage)
  if (!amended)
    return {
      ...base,
      writerHash: base.manifest.writerSha256,
      schema: stage === 'revision' ? revisionSchema : proofSchema,
    }
  assert.equal(stage, 'study', 'Only the comparison can adopt the follow-up writer')
  const followUp = inputsFor('revision')
  assert.equal(followUp.manifest.originalManifest, sha(base.design))
  assert.equal(sha(followUp.instructions), followUp.manifest.writerSha256)
  const fingerprint = () => ({
    ...base.fingerprint(),
    'revision/manifest.json': sha(followUp.read('manifest.json')),
    'revision/writer.md': sha(followUp.read('writer.md')),
  })
  return {
    ...base,
    instructions: followUp.instructions,
    writerHash: followUp.manifest.writerSha256,
    schema: revisionSchema,
    fingerprint,
  }
}

export function approvedInputs(stage) {
  assert.ok(
    ['pilot', 'revision', 'study'].includes(stage),
    'Explicitly choose pilot, revision or study',
  )
  const approval = permission.parse(JSON.parse(inputsFor(stage).read(stage + '.approval.json')))
  const context = proposalInputs(stage, !!approval.revisionReview)
  const inputs = context.fingerprint()
  assert.equal(approval.manifest, inputs['manifest.json'])
  assert.equal(approval.stage, stage)
  if (stage !== 'pilot') {
    const report = original('pilot.report.json')
    assert.equal(approval.pilotReview, sha(report))
    assert.equal(JSON.parse(report).readyForReview, true)
    assert.equal(JSON.parse(report).journal, sha(original('pilot.jsonl')))
    const recorded = JSON.parse(original('pilot.jsonl').split('\n')[0]).approval
    for (const field of ['model', 'cli', 'effort']) assert.equal(approval[field], recorded[field])
  }
  if (approval.revisionReview) {
    const report = original('revision/revision.report.json')
    const journal = original('revision/revision.jsonl')
    const summary = JSON.parse(report)
    assert.equal(approval.revisionReview, sha(report))
    assert.equal(summary.stage, 'revision')
    assert.equal(summary.readyForReview, true)
    assert.equal(summary.journal, sha(journal))
    const header = JSON.parse(journal.split('\n')[0])
    assert.equal(header.stage, 'revision')
    assert.deepEqual(header.approval, approvedInputs('revision').approval)
    assert.equal(header.writer, context.writerHash)
    assert.equal(header.schema, sha(JSON.stringify(context.schema)))
  }
  return { ...context, approval, inputs }
}
