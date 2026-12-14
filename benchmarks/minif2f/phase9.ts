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
import { proofnet } from './proofnet.ts'
import { openSession, schemaHash } from './submissions.ts'
import { candidate } from './verify.ts'
import { hash } from './panel.ts'
import { queueStudy, assignmentFor } from './priority-study.ts'
import { adaptive, rules, book } from './adaptive.ts'

const dir = resolve('.data/phase9/comparison')
const read = (name: string) => JSON.parse(readFileSync(resolve(dir, name + '.json'), 'utf8'))
function save(name: string, obj: unknown) {
  writeFileSync(resolve(dir, name + '.json'), JSON.stringify(obj, null, 2) + '\n', {
    mode: 0o600,
    flush: true,
    flag: 'wx',
  })
}
const pool = proofnet()
const tasks = pool.tasks.slice(0, adaptive.blocks * adaptive.width)
const digest = hash({ prior: pool.digest, targets: assignmentFor(tasks, adaptive.blocks, book) })
const panel = { tasks, digest, candidates: tasks.length }
const spec = {
  adaptive,
  prior: pool.digest,
  digest,
  assignment: assignmentFor(tasks, adaptive.blocks, book),
  worker: contestWorkerHash,
  schema: schemaHash('rated'),
}

function history() {
  const raw = execFileSync(process.execPath, ['benchmarks/minif2f/phase8.ts', 'audit'], {
    encoding: 'utf8',
  })
  assert.equal(raw, readFileSync(resolve(dir, '../../phase8/result.json'), 'utf8'))
  const prior = JSON.parse(raw)
  const priorOffers = prior.blocks.flatMap(
    (b: { rows: { target: string; family: string }[] }) => b.rows,
  )
  assert(prior.stop === 'complete' && priorOffers.length === 54)
  for (const x of spec.assignment)
    assert(
      !priorOffers.some(
        (p: { target: string; family: string }) => p.target === x.target || p.family === x.family,
      ),
    )
  assert.deepEqual(pool, read('../panel'))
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
    const live = await queueStudy(tasks, db, hash(spec), digest, rules, {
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
            model: adaptive.model,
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
    const audit = await queueStudy(tasks, db, hash(spec), digest, rules)
    assert.deepEqual(audit, live)
    assert(
      workers === 72 &&
        workers === closed &&
        turns === 120 &&
        live.peak === 3 &&
        live.stop === 'no_verified_repair' &&
        live.comparison.totals.flex.cost.calls === 72,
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
    return { digest: hash(plan), checked: checked.checked, tested, algebra, adaptive }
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
    const run = () => queueStudy(tasks, db, scope, digest, rules)
    if (cmd === '--live') {
      const result = await queueStudy(tasks, db, scope, digest, rules, {
        before,
        writer: openSession,
        check: boundChecker(panel),
        progress: (event) => console.error(JSON.stringify({ ...event, at: Date.now() })),
      })
      assert.deepEqual(result, await run())
      save('report', result)
    }
    const result = await run()
    assert(db.events(adaptive.campaign)[0].time >= started.at)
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
