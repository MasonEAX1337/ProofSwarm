import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { signedIn } from '../../server/adapters.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { controls } from './cli.ts'
import { machine } from './phase2.ts'
import { preflight, boundChecker } from './escalation-panel.ts'
import { mathControls } from './third-panel.ts'
import { difficultyPanel } from './difficulty-panel.ts'
import { openSession, schemaHash } from './submissions.ts'
import { candidate } from './verify.ts'
import { hash } from './panel.ts'
import { priorityStudy, targets } from './priority-study.ts'
import { priority } from './priority-evidence.ts'

const dir = resolve('.data/phase8/comparison')
const read = (name: string) => JSON.parse(readFileSync(resolve(dir, name + '.json'), 'utf8'))
function save(name: string, obj: unknown) {
  writeFileSync(resolve(dir, name + '.json'), JSON.stringify(obj, null, 2) + '\n', {
    mode: 0o600,
    flush: true,
    flag: 'wx',
  })
}
const pool = difficultyPanel()
const tasks = pool.tasks.slice(priority.after, priority.after + priority.blocks * priority.width)
const digest = hash({ prior: pool.digest, targets: targets(tasks) })
const panel = { tasks, digest, candidates: tasks.length }
const spec = {
  priority,
  digest,
  assignment: targets(tasks),
  worker: contestWorkerHash,
  schema: schemaHash('rated'),
}

function history() {
  const raw = execFileSync(process.execPath, ['benchmarks/minif2f/phase7.ts', 'audit'], {
    encoding: 'utf8',
  })
  assert.equal(raw, readFileSync(resolve(dir, '../../phase7/result.json'), 'utf8'))
  const prior = JSON.parse(raw)
  assert.deepEqual(
    prior.rows.map((r: { target: string }) => r.target),
    pool.tasks.slice(0, priority.after).map((t) => t.statementHash),
  )
  return {
    prior: prior.tip,
    archive: sha(raw),
    registration: sha(readFileSync(resolve(dir, '../preregistration.md'))),
  }
}

async function rehearse() {
  const db = new BudgetLedger(':memory:')
  let workers = 0,
    turns = 0,
    closed = 0
  try {
    const live = await priorityStudy(tasks, db, hash(spec), digest, {
      before() {},
      writer: async (effort, format) => {
        assert(format === 'rated')
        const thread = sha('worker' + ++workers)
        let calls = 0
        const u = (n: number) => ({
          inputTokens: 8 * n,
          cachedInputTokens: n,
          outputTokens: 2 * n,
          reasoningOutputTokens: n,
          totalTokens: 10 * n,
        })
        return {
          close() {
            closed++
          },
          ask: async () => ({
            thread,
            turn: sha('turn' + ++turns),
            model: priority.model,
            schema: schemaHash(format),
            effort,
            response: JSON.stringify({ proof: 'simp', note: '', route: 'partial' }),
            usage: u(1),
            cumulative: u(++calls),
          }),
        }
      },
      check: async (t, proof) => ({
        ok: false,
        log: 'synthetic',
        source: sha(candidate(t, { kind: 'direct', proof })),
        panel: digest,
        target: t.statementHash,
      }),
    })
    const audit = await priorityStudy(tasks, db, hash(spec), digest)
    assert.deepEqual(audit, live)
    assert(
      workers === 24 &&
        workers === closed &&
        turns === 48 &&
        live.peak === 3 &&
        live.stop === 'no_repair_gain' &&
        live.comparison.policies.priority.cost.calls === 36,
    )
    return {
      assignment: hash(spec),
      synthetic: true,
      providerCalls: 0,
      workers,
      turns,
      peak: live.peak,
      stop: live.stop,
    }
  } finally {
    db.close()
  }
}

async function main() {
  const [cmd, arg, ...extra] = process.argv.slice(2)
  assert(!extra.length)
  if (cmd === 'rehearse' && !arg) return rehearse()
  if (cmd === 'seal' && !arg) {
    const environment = machine(),
      exposure = history()
    assert(await signedIn())
    ;(await openSession('medium', 'rated')).close()
    const checked = await preflight(panel),
      tested = await controls(),
      algebra = await mathControls()
    assert.deepEqual(tested, { accepted: 2, rejected: 2 })
    assert.deepEqual(algebra, { accepted: 1, rejected: 1 })
    assert.deepEqual(machine(), environment)
    const plan = { spec, environment, exposure, checked, tested, algebra, created: Date.now() }
    mkdirSync(dir, { mode: 0o700 })
    save('plan', plan)
    return { digest: hash(plan), checked: checked.checked, tested, algebra, priority }
  }
  assert(
    (cmd === 'audit' && !arg) || (cmd === '--live' && arg),
    'Use rehearse, seal, --live <digest> or audit',
  )
  const plan = read('plan'),
    scope = hash(plan)
  assert.deepEqual(plan.spec, spec)
  assert.deepEqual(plan.exposure, history())
  assert.equal(plan.checked.digest, digest)
  assert.equal(plan.checked.checked, tasks.length)
  assert.deepEqual(plan.tested, { accepted: 2, rejected: 2 })
  assert.deepEqual(plan.algebra, { accepted: 1, rejected: 1 })
  const before = () => {
    assert.equal(hash(read('plan')), scope)
    assert.deepEqual(machine(), plan.environment)
  }
  if (cmd === '--live') {
    assert.equal(scope, arg)
    before()
    assert(await signedIn())
    save('started', { digest: scope, at: Date.now() })
  }
  const started = read('started')
  assert(started.digest === scope && started.at >= plan.created)
  const db = new BudgetLedger(resolve(dir, 'ledger.sqlite'))
  try {
    const run = () => priorityStudy(tasks, db, scope, digest)
    if (cmd === '--live') {
      const result = await priorityStudy(tasks, db, scope, digest, {
        before,
        writer: openSession,
        check: boundChecker(panel),
        progress: (event) => console.error(JSON.stringify({ ...event, at: Date.now() })),
      })
      assert.deepEqual(result, await run())
      save('report', result)
    }
    const result = await run()
    assert(db.events(priority.campaign)[0].time >= started.at)
    assert.deepEqual(result, read('report'))
    return result
  } finally {
    db.close()
  }
}
if (import.meta.main)
  try {
    console.log(JSON.stringify(await main(), null, 2))
  } catch (error) {
    console.error(error instanceof Error ? error.message.split('\n')[0] : 'Study stopped')
    process.exitCode = 1
  }
