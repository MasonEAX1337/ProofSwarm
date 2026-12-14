import assert from 'node:assert/strict'
import { qualification } from './qualification.ts'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { signedIn } from '../../server/adapters.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { controls } from './cli.ts'
import { machine } from './phase2.ts'
import { preflight, examBand } from './escalation-panel.ts'
import { thirdChecker, thirdPanel, mathControls } from './third-panel.ts'
import type { Amendment } from './third-recovery.ts'
import {
  inspectThird,
  reviewOpening,
  auditThird,
  runThird,
  protocol,
  thirdPrompt,
} from './third-study.ts'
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
    ((cmd === 'audit' || cmd === 'inspect' || cmd === 'amend') && !arg) ||
      ((cmd === '--live' || cmd === '--resume') && arg),
    'Use rehearse, seal, audit, inspect, amend, --live <digest> or --resume <digest>',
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
  const amended = existsSync(resolve(dir, 'amendment.json'))
  if (cmd !== '--live') assert.equal(read('started').digest, scope)
  function evidence() {
    const records = ['0-1', '0-2', '1-1', '1-2'].map((name) => read('../interruption/' + name))
    const registration = sha(readFileSync(resolve(dir, '../amendment.md')))
    return { records, registration }
  }
  if (cmd === 'amend') {
    assert(!amended)
    const db = new BudgetLedger(file)
    try {
      const archive = db.events(protocol.campaign),
        environment = machine()
      assert.deepEqual({ ...environment, git: plan.environment.git }, plan.environment)
      const { records, registration } = evidence()
      const extension = {
        scope,
        environment,
        entries: archive.length,
        tip: archive.at(-1)?.digest,
        records: hash(records),
        registration,
        created: Date.now(),
      }
      const seal = hash(extension)
      const opening = await reviewOpening(tasks, archive, scope, digest, {
        entries: archive.length,
        records,
        seal,
      })
      assert(extension.created >= opening.detail.lastCheck)
      assert.deepEqual(await controls(), plan.tested)
      assert.deepEqual(await mathControls(), plan.algebra)
      assert.deepEqual(machine(), environment)
      save('amendment', extension)
      return opening.detail
    } finally {
      db.close()
    }
  }
  let amendment: Amendment | undefined
  let environment = plan.environment
  if (amended) {
    const ext = read('amendment')
    const { records, registration } = evidence()
    assert.equal(ext.scope, scope)
    assert.deepEqual({ ...ext.environment, git: plan.environment.git }, plan.environment)
    assert.equal(ext.records, hash(records))
    assert.equal(ext.registration, registration)
    assert.equal(ext.tip, records[0].tip)
    amendment = { entries: ext.entries, records, seal: hash(ext) }
    environment = ext.environment
  }
  if (cmd === 'audit' || cmd === 'inspect') {
    if (amendment) assert.equal(read('resumed').digest, amendment.seal)
    const db = new BudgetLedger(file)
    try {
      const events = db.events(protocol.campaign)
      if (cmd === 'inspect') return await inspectThird(tasks, events, scope, digest, amendment)
      const report = await auditThird(tasks, events, scope, digest, amendment)
      assert.deepEqual(report, read('report'))
      return report
    } finally {
      db.close()
    }
  }
  assert.equal(cmd, amendment ? '--resume' : '--live')
  assert.equal(arg, amendment?.seal ?? scope)
  const before = () => {
    assert.equal(hash(read('plan')), scope)
    if (amendment) assert.equal(hash(read('amendment')), amendment.seal)
    assert.deepEqual(machine(), environment)
  }
  before()
  assert(await signedIn())
  const check = thirdChecker()
  save(amendment ? 'resumed' : 'started', { digest: arg, at: Date.now() })
  const db = new BudgetLedger(file)
  try {
    const tip = await runThird(
      tasks,
      db,
      scope,
      digest,
      {
        before,
        writer: openSession,
        check,
        progress: (event) => console.error(JSON.stringify({ ...event, at: Date.now() })),
      },
      amendment,
    )
    const report = await auditThird(tasks, db.events(protocol.campaign), scope, digest, amendment)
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
