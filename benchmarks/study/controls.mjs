// Run the real upstream checker with deliberately unfinished proofs, serially.
import { revisionDesign } from './plan.mjs'
import { readFileSync, appendFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { checkMathlib } from '../../server/mathlib.ts'
import { createRun } from '../../server/runner.ts'
import { generatedSource } from '../../server/proofs.ts'
import { sha } from '../../verifier/official/pins.ts'

export const file = (name) => resolve(import.meta.dirname, '../../.data/v0.4', name)
export function inputsFor(stage) {
  assert.ok(['pilot', 'revision', 'study'].includes(stage))
  const revised = stage === 'revision'
  if (revised) revisionDesign()
  const path = (name) => file((revised ? 'revision/' : '') + name)
  const read = (name) => readFileSync(path(name), 'utf8')
  const design = read('manifest.json')
  const manifest = JSON.parse(design)
  const instructions = revised ? read('writer.md') : undefined
  const inputs = ['manifest.json', 'packets.json', 'schedule.csv', 'controls.jsonl']
  if (revised) inputs.push('writer.md')
  const fingerprint = () => Object.fromEntries(inputs.map((name) => [name, sha(read(name))]))
  return { design, manifest, read, path, instructions, fingerprint }
}
export const image = () =>
  execFileSync('docker', ['image', 'inspect', 'proofswarm-mathlib:4.33.1', '--format', '{{.Id}}'], {
    encoding: 'utf8',
  }).trim()

const unsolved = (log) =>
  /error: unsolved goals/.test(log) &&
  log.includes('⊢') &&
  (log.match(/: error:/g) ?? []).length === 1

export async function preflight(execute = false, stage = 'pilot') {
  const { design, manifest, path } = inputsFor(stage)
  const controls = path('controls.jsonl')
  const id = image()
  const prior = existsSync(controls)
    ? readFileSync(controls, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    : []
  for (const t of manifest.targets) {
    const r = createRun({
      problem: t.id,
      policy: 'single',
      agents: 1,
      budget: 1,
      minutes: 5,
      engine: 'proof',
    })
    const code = generatedSource(r, {
      index: 1,
      branch: 0,
      stage: 'goal',
      started: 0,
      state: 'active',
      tactic: 'skip',
    })
    const matches = (e) =>
      e.target === t.id && e.source === sha(code) && e.manifest === sha(design) && e.image === id
    const last = prior.findLast(matches)
    if (last?.pass && last.ok === false && unsolved(last.log)) continue
    assert.ok(execute, 'Missing an unsolved-goal control for ' + t.id)
    assert.equal(image(), id)
    const entry = {
      target: t.id,
      source: sha(code),
      manifest: sha(design),
      image: id,
      started: Date.now(),
    }
    try {
      const check = await checkMathlib(r.target, code, 300000)
      Object.assign(entry, check)
      entry.pass = !check.ok && unsolved(check.log)
    } catch (e) {
      entry.fault = e.message
      entry.pass = false
    }
    entry.ended = Date.now()
    appendFileSync(controls, JSON.stringify(entry) + '\n', { flush: true })
    assert.ok(entry.pass, 'Check failed for ' + t.id + ' — review the local control log.')
    console.log('Unsolved goal', t.id)
  }
  assert.equal(image(), id)
  console.log('All controls verified for', id)
  return id
}

if (import.meta.main)
  await preflight(
    process.argv.includes('--run'),
    process.argv.includes('--revision') ? 'revision' : 'pilot',
  )
