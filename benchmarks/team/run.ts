import { readFileSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { z } from 'zod'
import assert from 'node:assert/strict'
import { createRun } from '../../server/runner.ts'
import { requestJSON, signedIn } from '../../server/adapters.ts'
import { proveHelper, synthesize } from '../../server/lemmas.ts'
import { Knowledge } from '../../server/knowledge.ts'
import { teamSearch } from '../../server/team.ts'
import { mathlibReady } from '../../server/mathlib.ts'
import { assertPinned, sha, versions } from '../../verifier/official/pins.ts'

import { localName as id, isolatedMemory, snapshotSchema } from './memory.ts'
const schema = z
  .object({
    name: id,
    problem: z.string().min(1),
    arm: z.enum(['single', 'independent', 'diagnostics', 'collaborative', 'adaptive']),
    definitions: z.string().max(6000),
    model: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9.-]+$/),
    effort: z.enum(['low', 'medium', 'high']),
    minutes: z.number().int().min(1).max(240),
    budget: z.number().int().min(1).max(100),
    tokenLimit: z.number().int().positive(),
    memory: id.optional(),
    snapshot: snapshotSchema.optional(),
    panel: z.array(z.string().min(1)).min(1).optional(),
  })
  .strict()
const dir = resolve('.data/team')
const command = (bin: string, ...args: string[]) =>
  execFileSync(bin, args, { encoding: 'utf8' }).trim()
const cli = () => command('codex', '--version')
const image = () =>
  command('docker', 'image', 'inspect', 'proofswarm-mathlib:4.33.1', '--format', '{{.Id}}')
export function environment() {
  return {
    cli: cli(),
    docker: image(),
    revision: command('git', 'rev-parse', 'HEAD'),
  }
}
type Binding = { worker: ReturnType<typeof environment>; config: string }
export async function runOne(idInput: string, binding?: Binding) {
  const name = id.parse(idInput)
  const approved = readFileSync(resolve(dir, name + '.json'), 'utf8')
  const config = schema.parse(JSON.parse(approved))
  if (name !== config.name) throw Error('Approval name mismatch')
  if (config.snapshot && (config.memory || !config.panel?.includes(config.problem)))
    throw Error('A frozen run requires its entire panel and no writable training library')
  if (config.panel && !config.snapshot) throw Error('Panel requires a frozen snapshot')
  if ((config.memory || config.snapshot) && !['collaborative', 'adaptive'].includes(config.arm))
    throw Error('Memory requires a graph arm')
  const { arm, model, effort, definitions, tokenLimit, budget, minutes, problem } = config
  const run = createRun({
    problem,
    minutes,
    budget,
    engine: 'proof',
    agents: arm === 'single' ? 1 : 3,
    policy: arm === 'single' || arm === 'independent' ? arm : 'adaptive',
  })
  if (
    !run.target.official ||
    run.target.official.reference ||
    !(await mathlibReady()) ||
    !(await signedIn())
  )
    throw Error('Requires a non-reference pinned problem, Docker Mathlib and ChatGPT')
  const worker = environment()
  const metadata = {
    ...worker,
    pins: versions,
    config: sha(approved),
    snapshot: config.snapshot?.sha256,
  }
  if (binding) {
    assert.deepEqual(worker, binding.worker, 'Changed worker')
    assert.equal(metadata.config, binding.config, 'Changed assignment')
  }
  mkdirSync(dir, { recursive: true })
  const file = resolve(dir, name + '.jsonl')
  writeFileSync(file, JSON.stringify(metadata) + '\n', { flag: 'wx', mode: 0o600 })
  const memory = config.snapshot
    ? isolatedMemory(dir, name, config.snapshot, config.panel!)
    : config.memory
      ? new Knowledge(resolve(dir, config.memory + '.sqlite'))
      : undefined
  try {
    const result = await teamSearch(
      run,
      { arm, settings: { model, effort }, tokenLimit, definitions },
      {
        memory,
        prove: proveHelper,
        finish: synthesize,
        append: (event) => appendFileSync(file, JSON.stringify(event) + '\n', { flush: true }),
        propose: (prompt, schema, settings, timeout) => {
          assertPinned()
          if (
            cli() !== metadata.cli ||
            image() !== metadata.docker ||
            (binding &&
              (command('git', 'rev-parse', 'HEAD') !== metadata.revision ||
                sha(readFileSync(resolve(dir, name + '.json'))) !== binding.config))
          )
            throw Error('Worker configuration changed')
          return requestJSON(prompt, schema, settings.model, timeout, settings.effort)
        },
      },
    )
    return { solved: result.solved, attempts: result.history.length, tokens: result.tokens }
  } finally {
    memory?.close()
  }
}
if (import.meta.main) {
  if (process.argv[2] !== '--live' || !process.argv[3] || process.argv.length !== 4)
    throw Error('Supply --live and the name of a reviewed local run')
  console.log(await runOne(process.argv[3]))
}
