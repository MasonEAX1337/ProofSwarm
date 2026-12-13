import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus, totalmem } from 'node:os'
import { join, resolve } from 'node:path'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { requestJSON, signedIn } from '../../server/adapters.ts'
import { proofSchema } from '../../server/proofs.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { lockedPanel, hash } from './panel.ts'
import { controls } from './cli.ts'
import { verify, typecheck } from './verify.ts'
import { config, development, prompt } from './comparison.ts'
import { run, audit } from './matched.ts'

const dir = resolve('.data/phase2/matched')
function save(name: string, value: unknown) {
  writeFileSync(join(dir, name + '.json'), JSON.stringify(value, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
}
const read = (name: string) => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'))
function assignment() {
  return {
    config,
    panel: lockedPanel().seal.digest,
    worker: contestWorkerHash,
    targets: development().map((task) => ({
      target: task.statementHash,
      stratum: task.stratum,
      first: sha(prompt({ task, role: 'probe' })),
      helpers: task.induction
        ? (['base', 'step'] as const).map((role) => sha(prompt({ task, role })))
        : [],
    })),
  }
}
function machine() {
  const cmd = (binary: string, ...args: string[]) =>
    execFileSync(binary, args, { timeout: 5000, encoding: 'utf8' }).trim()
  assert.equal(
    cmd(
      'git',
      'status',
      '--porcelain',
      '--',
      'server',
      'benchmarks/minif2f',
      'verifier',
      'skills',
      'shared.ts',
      'package.json',
      'package-lock.json',
    ),
    '',
    'Uncommitted experiment changes',
  )
  return {
    git: cmd('git', 'rev-parse', 'HEAD'),
    node: process.version,
    cli: cmd('codex', '--version'),
    image: cmd('docker', 'image', 'inspect', 'proofswarm-mathlib:4.33.1', '--format', '{{.Id}}'),
    cpu: cpus()[0].model,
    platform: process.platform,
    arch: process.arch,
    ram: totalmem(),
  }
}
async function main() {
  const [cmd, arg, ...rest] = process.argv.slice(2)
  assert(!rest.length)
  const tasks = development()
  if (cmd === 'rehearse' && !arg) {
    const db = new BudgetLedger(':memory:')
    try {
      const digest = hash(assignment())
      const result = await run(tasks, db, digest, {
        before: () => {},
        generate: async () => ({
          response: JSON.stringify({ proof: 'skip', note: '' }),
          metadata: { tokens: 10 },
        }),
        check: async (t, s) => ({
          stage: s.kind,
          log: 'synthetic rejection',
          ok: false,
          solved: false,
          target: t.statementHash,
          panel: lockedPanel().seal.digest,
        }),
      })
      assert.deepEqual((await audit(tasks, db, digest)).stats, result.stats)
      return { digest, synthetic: true, providerCalls: 0, stats: result.stats }
    } finally {
      db.close()
    }
  }
  if (cmd === 'seal' && !arg) {
    const plan = {
      assignment: assignment(),
      machine: machine(),
      preflight: await typecheck(),
      controls: await controls(),
      created: Date.now(),
    }
    assert(await signedIn(), 'ChatGPT login required')
    mkdirSync(resolve('.data/phase2'), { recursive: true, mode: 0o700 })
    mkdirSync(dir, { mode: 0o700 })
    save('plan', plan)
    return { digest: hash(plan), assignment: hash(plan.assignment), config }
  }
  if (cmd !== 'audit' && cmd !== '--live')
    throw Error('Expected rehearse, seal, --live <digest> or audit')
  const plan = read('plan'),
    digest = hash(plan)
  assert.deepEqual(assignment(), plan.assignment)
  const dbPath = join(dir, 'ledger.sqlite')
  if (cmd === 'audit' && !arg) {
    assert.equal(read('started').digest, digest)
    const db = new BudgetLedger(dbPath)
    try {
      const result = await audit(tasks, db, digest)
      assert.deepEqual(read('report'), result)
      return result
    } finally {
      db.close()
    }
  }
  assert(cmd === '--live' && arg === digest, 'Missing or changed digest')
  const before = () => {
    assert.equal(hash(read('plan')), digest)
    assert.deepEqual(machine(), plan.machine, 'Environment changed')
  }
  before()
  assert(await signedIn(), 'ChatGPT login required')
  save('started', { digest, at: Date.now() })
  const db = new BudgetLedger(dbPath)
  try {
    const report = await run(tasks, db, digest, {
      before,
      generate: (text, ms) => requestJSON(text, proofSchema, config.model, ms, config.effort),
      check: verify,
      notify: (s) =>
        console.error(
          JSON.stringify({
            completed: s.offered,
            calls: s.physical.calls,
            tokens: s.physical.tokens,
            paired: s.triggered,
          }),
        ),
    })
    const checked = await audit(tasks, db, digest)
    assert.deepEqual(checked.stats, report.stats)
    save('report', checked)
    return checked
  } finally {
    db.close()
  }
}
if (import.meta.main) {
  try {
    console.log(JSON.stringify(await main(), null, 2))
  } catch (e) {
    console.error(e instanceof Error ? e.message.split('\n')[0] : 'Campaign unavailable')
    process.exitCode = 1
  }
}
