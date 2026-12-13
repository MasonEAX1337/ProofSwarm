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
import { scalingPanel } from './scaling-panel.ts'
import { checker, escalationPanel, preflight, examBand } from './escalation-panel.ts'
import { audit, conduct, experiment } from './escalation.ts'
import { costReview } from './escalation-costs.ts'
import { prompt } from './comparison.ts'
import { candidate } from './verify.ts'
import { writerProcess, type Effort } from './threads.ts'
import { hash } from './panel.ts'

const dir = resolve('.data/phase5/comparison')
const read = (name: string) => JSON.parse(readFileSync(resolve(dir, name + '.json'), 'utf8'))
function save(name: string, obj: unknown) {
  writeFileSync(resolve(dir, name + '.json'), JSON.stringify(obj, null, 2) + '\n', {
    mode: 0o600,
    flush: true,
    flag: 'wx',
  })
}
const panel = escalationPanel()
const { tasks, digest } = panel
const spec = {
  experiment,
  digest,
  worker: contestWorkerHash,
  targets: tasks.map((t) => ({
    target: t.statementHash,
    band: examBand(t),
    family: sha(t.family),
    packet: sha(prompt({ task: t, role: 'probe' })),
  })),
}
const assignment = hash(spec)
function history() {
  // Verify both parts of the previous run, including its unscored statement.
  const prior = (cmd: string) =>
    JSON.parse(
      execFileSync(process.execPath, ['benchmarks/minif2f/phase4.ts', '--unused', cmd], {
        encoding: 'utf8',
      }),
    )
  const opening = prior('inspect'),
    end = prior('audit')
  const exposed = scalingPanel().tasks.map((t) => t.statementHash)
  const index = opening.opening.used - 1
  assert.deepEqual(
    [...opening.prior.rows, ...end.rows].map((r) => r.target),
    exposed.filter((_, i) => i !== index),
  )
  assert(!tasks.some((t) => exposed.includes(t.statementHash)))
  return { opening: opening.opening.tip, tip: end.tip, exposed: hash(exposed) }
}
async function open(effort: Effort) {
  const session = writerProcess(effort)
  try {
    await session.open()
    return session
  } catch (e) {
    session.close()
    throw e
  }
}

async function rehearsal() {
  const db = new BudgetLedger(':memory:')
  let workers = 0,
    turns = 0
  try {
    const tip = await conduct(tasks, db, assignment, digest, {
      before: () => {},
      writer: async (effort) => {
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
          close: () => {},
          ask: async () => ({
            thread,
            turn: sha('turn' + ++turns),
            model: experiment.model,
            effort,
            response: JSON.stringify({ proof: 'skip', note: '' }),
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
    const r = await audit(tasks, db.events(experiment.campaign), assignment, digest)
    assert.equal(tip, r.tip)
    assert.equal(r.stop, 'small_ceiling')
    assert.equal(r.physical.calls, 160)
    return { assignment, digest, synthetic: true, providerCalls: 0, stop: r.stop, workers, turns }
  } finally {
    db.close()
  }
}
async function main() {
  const [cmd, arg, ...extra] = process.argv.slice(2)
  assert(!extra.length)
  if (cmd === 'rehearse' && !arg) return rehearsal()
  if (cmd === 'seal' && !arg) {
    const environment = machine(),
      exposure = history()
    assert(await signedIn())
    for (const level of ['medium', 'xhigh'] as const) (await open(level)).close()
    const checked = await preflight(panel),
      tested = await controls()
    assert.deepEqual(tested, { accepted: 2, rejected: 2 })
    assert.deepEqual(machine(), environment)
    const plan = { spec, environment, exposure, checked, tested, created: Date.now() }
    mkdirSync(dir, { mode: 0o700 })
    save('plan', plan)
    return { digest: hash(plan), assignment, checked: checked.checked, tested, experiment }
  }
  assert(
    ((cmd === 'audit' || cmd === 'costs') && !arg) || (cmd === '--live' && arg),
    'Use rehearse, seal, audit, costs or --live <digest>',
  )
  const plan = read('plan'),
    scope = hash(plan)
  assert.deepEqual(plan.spec, spec)
  assert.deepEqual(plan.exposure, history())
  assert.equal(plan.checked.digest, digest)
  assert.equal(plan.checked.checked, tasks.length)
  assert.deepEqual(plan.tested, { accepted: 2, rejected: 2 })
  const file = resolve(dir, 'ledger.sqlite')
  if (cmd === 'audit' || cmd === 'costs') {
    assert.equal(read('started').digest, scope)
    const db = new BudgetLedger(file)
    try {
      const events = db.events(experiment.campaign)
      const report = await audit(tasks, events, scope, digest)
      assert.deepEqual(report, read('report'))
      return cmd === 'costs' ? costReview(report, events) : report
    } finally {
      db.close()
    }
  }
  assert.equal(arg, scope)
  const before = () => {
    assert.equal(hash(read('plan')), scope)
    assert.deepEqual(machine(), plan.environment)
  }
  before()
  assert(await signedIn())
  const check = checker()
  save('started', { digest: scope, at: Date.now() })
  const db = new BudgetLedger(file)
  try {
    const tip = await conduct(tasks, db, scope, digest, {
      before,
      writer: open,
      check,
      progress: (event) => console.error(JSON.stringify({ ...event, at: Date.now() })),
    })
    const report = await audit(tasks, db.events(experiment.campaign), scope, digest)
    assert.equal(report.tip, tip)
    save('report', report)
    return report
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
