import assert from 'node:assert/strict'
import { qualification } from './qualification.ts'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { signedIn } from '../../server/adapters.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { controls } from './cli.ts'
import { machine } from './phase2.ts'
import { preflight, examBand } from './escalation-panel.ts'
import { thirdChecker, thirdPanel, mathControls } from './third-panel.ts'
import { auditThird, runThird, protocol, thirdPrompt } from './third-study.ts'
import { openSession, schemaHash } from './submissions.ts'
import { prompt } from './comparison.ts'
import { candidate } from './verify.ts'
import { hash } from './panel.ts'

const dir = resolve('.data/phase6/comparison')
const read = (name: string) => JSON.parse(readFileSync(resolve(dir, name + '.json'), 'utf8'))
function save(name: string, obj: unknown) {
  writeFileSync(resolve(dir, name + '.json'), JSON.stringify(obj, null, 2) + '\n', {
    mode: 0o600,
    flush: true,
    flag: 'wx',
  })
}
const panel = thirdPanel()
const { tasks, digest } = panel
const spec = {
  protocol,
  digest,
  worker: contestWorkerHash,
  targets: tasks.map((t) => ({
    target: t.statementHash,
    band: examBand(t),
    family: sha(t.family),
    packet: sha(thirdPrompt(t)),
    original: sha(prompt({ task: t, role: 'probe' })),
  })),
}
const assignment = hash(spec)
// No code is loaded from the private research directory. Require a sealed,
// completed qualification on previously exposed tasks and its audited report.
async function history() {
  const { prior, exposed, report } = await qualification('audit')
  assert(report?.pass, 'Qualification required')
  assert.deepEqual(report, read('../qualified'))
  return {
    tip: prior,
    exposed,
    qualification: report.tip,
    registration: sha(readFileSync(resolve(dir, '../preregistration.md'))),
  }
}
async function rehearsal() {
  const db = new BudgetLedger(':memory:')
  let workers = 0,
    turns = 0
  try {
    const tip = await runThird(tasks, db, assignment, digest, {
      before: () => {},
      writer: async (effort, format) => {
        assert(format)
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
            model: protocol.model,
            schema: schemaHash(format),
            effort,
            response: JSON.stringify({ proof: 'simp', note: '' }),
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
    const r = await auditThird(tasks, db.events(protocol.campaign), assignment, digest)
    assert.equal(tip, r.tip)
    assert.equal(r.stop, 'no_gain')
    assert.equal(r.physical.calls, 200)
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
      exposure = await history()
    assert(await signedIn())
    for (const level of ['medium', 'xhigh'] as const) (await openSession(level, 'attempt')).close()
    ;(await openSession('medium', 'original')).close()
    const checked = await preflight(panel),
      tested = await controls(),
      algebra = await mathControls()
    assert.deepEqual(tested, { accepted: 2, rejected: 2 })
    assert.deepEqual(machine(), environment)
    const plan = { spec, environment, exposure, checked, tested, algebra, created: Date.now() }
    mkdirSync(dir, { mode: 0o700 })
    save('plan', plan)
    return { digest: hash(plan), assignment, checked: checked.checked, tested, algebra, protocol }
  }
  assert(
    (cmd === 'audit' && !arg) || (cmd === '--live' && arg),
    'Use rehearse, seal, audit or --live <digest>',
  )
  const plan = read('plan'),
    scope = hash(plan)
  assert.deepEqual(plan.spec, spec)
  assert.deepEqual(plan.exposure, await history())
  assert.equal(plan.checked.digest, digest)
  assert.equal(plan.checked.checked, tasks.length)
  assert.deepEqual(plan.tested, { accepted: 2, rejected: 2 })
  assert.deepEqual(plan.algebra, { accepted: 1, rejected: 1 })
  const file = resolve(dir, 'ledger.sqlite')
  if (cmd === 'audit') {
    assert.equal(read('started').digest, scope)
    const db = new BudgetLedger(file)
    try {
      const events = db.events(protocol.campaign)
      const report = await auditThird(tasks, events, scope, digest)
      assert.deepEqual(report, read('report'))
      return report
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
  const check = thirdChecker()
  save('started', { digest: scope, at: Date.now() })
  const db = new BudgetLedger(file)
  try {
    const tip = await runThird(tasks, db, scope, digest, {
      before,
      writer: openSession,
      check,
      progress: (event) => console.error(JSON.stringify({ ...event, at: Date.now() })),
    })
    const report = await auditThird(tasks, db.events(protocol.campaign), scope, digest)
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
