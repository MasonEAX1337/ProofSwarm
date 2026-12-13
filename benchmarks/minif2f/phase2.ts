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
import { run, audit, validateAmendment, type Amendment } from './matched.ts'

const dir = resolve('.data/phase2/matched')
function save(name: string, value: unknown) {
  writeFileSync(join(dir, name + '.json'), JSON.stringify(value, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
}
const read = (name: string) => JSON.parse(readFileSync(join(dir, name + '.json'), 'utf8'))
export function assignment() {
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
export function machine() {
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
  if (!['audit', '--live', 'amend', '--continue'].includes(cmd))
    throw Error('Expected rehearse, seal, --live <digest>, amend, --continue <digest> or audit')
  const plan = read('plan'),
    digest = hash(plan)
  assert.deepEqual(assignment(), plan.assignment)
  const dbPath = join(dir, 'ledger.sqlite')
  if (cmd === 'amend' && !arg) {
    assert.equal(read('started').digest, digest)
    const current = machine()
    assert.deepEqual({ ...current, git: plan.machine.git }, plan.machine)
    const db = new BudgetLedger(dbPath)
    try {
      const events = db.events(config.campaign)
      const last = events.at(-1),
        reserved = events.at(-2)
      assert(events.length === 11 && last?.kind === 'settle' && reserved?.kind === 'reserve')
      assert(
        !last.halt &&
          last.charges[0].evidence?.fault === 'checker' &&
          reserved.request.context.role === 'handoff',
      )
      const task = tasks[2],
        proof = last.charges[0].evidence?.proof
      assert.equal(task.statementHash, reserved.request.context.target)
      assert(typeof proof === 'string')
      const check = () => verify(task, { kind: 'direct', proof }, config.checkMs, true)
      const note = {
        priorTip: last.digest,
        original: digest,
        git: current.git,
        confirmation: await check(),
        repeat: await check(),
      }
      await validateAmendment(tasks, events, digest, note)
      save('amendment', note)
      return {
        digest: hash(note),
        previousCalls: 5,
        untouched: tasks.length - 3,
        exploratory: true,
      }
    } finally {
      db.close()
    }
  }
  if (cmd === 'audit' && !arg) {
    assert.equal(read('started').digest, digest)
    const db = new BudgetLedger(dbPath)
    try {
      const result = await audit(tasks, db, digest)
      if (result.exploratory) {
        const amendment = read('amendment')
        const change = db
          .events(config.campaign)
          .find((e) => e.kind === 'decision' && e.run === 'amendment')
        assert(change?.kind === 'decision')
        assert.deepEqual(amendment, change.detail)
        assert.equal(read('continued').digest, hash(amendment))
      }
      assert.deepEqual(read('report'), result)
      return result
    } finally {
      db.close()
    }
  }
  const note: Amendment | undefined = cmd === '--continue' ? read('amendment') : undefined
  assert(
    (cmd === '--live' && arg === digest) || (note && arg === hash(note)),
    'Missing or changed digest',
  )
  const before = () => {
    assert.equal(hash(read('plan')), digest)
    if (note) assert.equal(hash(read('amendment')), arg)
    assert.deepEqual(
      machine(),
      { ...plan.machine, git: note?.git ?? plan.machine.git },
      'Environment changed',
    )
  }
  before()
  assert(await signedIn(), 'ChatGPT login required')
  save(note ? 'continued' : 'started', { digest: arg, at: Date.now() })
  const db = new BudgetLedger(dbPath)
  try {
    const report = await run(
      tasks,
      db,
      digest,
      {
        before,
        generate: (text, ms) => requestJSON(text, proofSchema, config.model, ms, config.effort),
        check: (t, s, ms) => verify(t, s, ms, true),
        notify: (s) =>
          console.error(
            JSON.stringify({
              completed: s.offered,
              calls: s.physical.calls,
              tokens: s.physical.tokens,
              paired: s.triggered,
            }),
          ),
      },
      note,
    )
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
