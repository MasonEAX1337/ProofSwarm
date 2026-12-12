// Execute one complete, previously assigned target and repetition. Never start another block.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { localName } from './memory.ts'
import { requireExposure } from './preflight.ts'
import { audit, design } from './panel.ts'
import { environment, runOne } from './run.ts'
import { packageAccepted, recheck } from '../../server/evaluation.ts'
import { assertPinned, sha } from '../../verifier/official/pins.ts'

type Plan = ReturnType<typeof design>
type Worker = ReturnType<typeof environment>
const dir = resolve('.data/team')
const path = (file: string) => resolve(dir, file)
const read = (file: string) => readFileSync(path(file), 'utf8')
const format = (x: unknown) => JSON.stringify(x, null, 2) + '\n'
const save = (file: string, data: string) =>
  writeFileSync(path(file), data, { flag: 'wx', mode: 0o600, flush: true })

export function assignment(name: string, spec: string, order: string) {
  const input = JSON.parse(spec)
  assert.equal(input.name, localName.parse(name))
  const plan = design(input)
  assert.equal(order, format(plan), 'Changed panel order')
  return plan
}

export function nextBlock(plan: Plan, number: number, exists: (file: string) => boolean) {
  const width = new Set(plan.rows.map((r) => r.condition)).size
  const start = (number - 1) * width
  assert.ok(
    Number.isSafeInteger(number) && number > 0 && start < plan.rows.length,
    'Invalid block number',
  )
  for (const [i, row] of plan.rows.entries()) {
    for (const suffix of ['.json', '.jsonl']) {
      assert.equal(
        exists(row.config.name + suffix),
        i < start,
        'Gap, partial block or duplicate assignment',
      )
    }
    if (i >= start)
      assert.ok(!exists(row.config.name + '.evaluation.sqlite'), 'Preexisting evaluation copy')
  }
  const rows = plan.rows.slice(start, start + width)
  assert.equal(new Set(rows.map((r) => r.condition)).size, width)
  assert.ok(
    rows.every(
      (r) => r.repetition === rows[0].repetition && r.config.problem === rows[0].config.problem,
    ),
  )
  return { previous: plan.rows.slice(0, start), rows }
}

function guard(worker: Worker) {
  assertPinned()
  assert.deepEqual(environment(), worker, 'Changed worker')
  assert.equal(
    execFileSync(
      'git',
      [
        'status',
        '--porcelain',
        '--',
        'server',
        'shared.ts',
        'verifier/official',
        'benchmarks/team',
        'skills',
        'package.json',
        'package-lock.json',
      ],
      { encoding: 'utf8' },
    ),
    '',
    'Uncommitted runner changes',
  )
}

function verifyPrefix(rows: Plan['rows'], worker: Worker) {
  for (const row of rows) {
    const header = JSON.parse(read(row.config.name + '.jsonl').split('\n', 1)[0])
    for (const [key, value] of Object.entries(worker))
      assert.equal(header[key], value, 'Different worker in earlier row')
  }
  audit(rows)
}

async function replay(name: string, problem: string, worker: Worker) {
  const events = read(name + '.jsonl')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.equal(events.at(-1)?.type, 'end')
  if (!events.at(-1).solved) return
  const wins = events.filter((e) => e.type === 'trial' && e.trial.outcome === 'goal')
  assert.equal(wins.length, 1)
  const { code, receipt } = wins[0].trial.final
  const item = packageAccepted(problem, code, receipt)
  mkdirSync(path('../review'), { recursive: true, mode: 0o700 })
  const base = '../review/' + item.sha256
  const body = format(item)
  if (existsSync(path(base + '.json'))) assert.equal(read(base + '.json'), body)
  else save(base + '.json', body)
  const file = base + '.recheck.json'
  if (!existsSync(path(file))) {
    guard(worker)
    const report = await recheck(item)
    guard(worker)
    save(
      file,
      format({
        revision: worker.revision,
        docker: worker.docker,
        certificate: sha(body),
        ...report,
      }),
    )
  }
  // The full prefix audit also checks the pins, source and axiom report.
  const existing = JSON.parse(read(file))
  assert.equal(existing.docker, worker.docker)
  assert.equal(existing.revision, worker.revision)
}

if (import.meta.main) {
  const [mode, raw, id, ...extra] = process.argv.slice(2)
  const name = localName.parse(raw)
  assert.ok(
    !extra.length && ((mode === 'freeze' && id === undefined) || (mode === '--live' && !!id)),
  )
  const spec = read(name + '.panel.json')
  const order = read(name + '.order.json')
  const plan = assignment(name, spec, order)
  const warm = plan.rows.find((row) => row.condition === 'warm')?.config
  if (warm?.snapshot) requireExposure(dir, JSON.parse(spec))
  const worker = environment()
  guard(worker)
  const binding = format({ panel: sha(spec), order: sha(order), worker })
  const file = name + '.execution.json'
  if (mode === 'freeze') {
    nextBlock(plan, 1, (f) => existsSync(path(f)))
    save(file, binding)
    console.log('Frozen panel', sha(binding), 'Maximum calls', plan.maximumCalls)
  } else {
    const confirm = () => {
      guard(worker)
      assert.equal(read(file), binding, 'Changed execution record')
      assert.equal(read(name + '.panel.json'), spec)
      assert.equal(read(name + '.order.json'), order)
    }
    confirm()
    const { previous, rows } = nextBlock(plan, Number(id), (f) => existsSync(path(f)))
    verifyPrefix(previous, worker)
    for (const row of rows) {
      confirm()
      const body = format(row.config)
      save(row.config.name + '.json', body)
      const outcome = await runOne(row.config.name, { worker, config: sha(body) })
      confirm()
      await replay(row.config.name, row.config.problem, worker)
      previous.push(row)
      verifyPrefix(previous, worker)
      console.log(
        'Audited row',
        previous.length,
        'of',
        plan.rows.length,
        outcome.attempts,
        'calls',
        outcome.tokens,
        'tokens',
      )
    }
    confirm()
    console.log('Completed block', id)
  }
}
