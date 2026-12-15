import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { signedIn } from '../../server/adapters.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { machine } from './phase2.ts'
import { fixtures, synthetic } from './phase12.ts'
import { boundChecker, preflight } from './escalation-panel.ts'
import { controls } from './diagnostic-controls.ts'
import { firstAttempt } from './hybrid-repair.ts'
import { run, settings } from './hybrid-study.ts'
import { hash } from './panel.ts'
import { proofnet } from './proofnet.ts'
import { openSession, schemaHash } from './submissions.ts'
import { candidate } from './verify.ts'

const dir = '.data/phase14/'
const read = (path: string) => readFileSync(path, 'utf8')
const load = (name: string) => JSON.parse(read(dir + name + '.json'))
function save(name: string, value: unknown) {
  writeFileSync(dir + name + '.json', JSON.stringify(value, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
}

export function inputs() {
  const pool = proofnet()
  const root = '.data/phase9/'
  const sums = read(root + 'SHA256SUMS').split('\n')
  for (const path of ['result.json', 'comparison/plan.json', 'comparison/ledger.sqlite']) {
    assert(sums.includes(sha(readFileSync(root + path)) + '  ' + path))
  }
  const history = JSON.parse(read(root + 'result.json'))
  const previous = JSON.parse(read(root + 'comparison/plan.json'))
  assert.equal(previous.spec.prior, pool.digest)
  assert.equal(history.panel, previous.spec.digest)
  const rows = history.blocks.flatMap((b: { rows: unknown[] }) => b.rows)
  assert.equal(rows.length, settings.prior)
  for (const [i, x] of rows.entries()) {
    assert.equal(x.target, pool.tasks[i].statementHash)
    assert.equal(x.family, sha(pool.tasks[i].family))
  }
  const tasks = pool.tasks.slice(settings.prior, settings.prior + settings.size)
  assert.equal(tasks.length, settings.size)
  const exposed = pool.tasks.slice(0, settings.prior + settings.size)
  assert.equal(new Set(exposed.map((t) => t.family)).size, exposed.length)
  assert.equal(new Set(exposed.map((t) => t.statementHash)).size, exposed.length)
  const registration = read(dir + 'registration.md')
  assert(registration.endsWith(read('docs/hybrid-repair.md')))
  const panel = hash({ pool: pool.digest, tasks })
  const spec = {
    settings,
    registration: sha(registration),
    pool: pool.digest,
    prior: history.tip,
    panel,
    worker: contestWorkerHash,
    versions,
    schema: schemaHash(settings.format),
    offers: tasks.map((t) => ({
      family: sha(t.family),
      target: t.statementHash,
      prompt: sha(firstAttempt(t).text),
    })),
  }
  return { tasks, spec }
}

// A synthetic negative first pass with six local repairs and twelve fallbacks.
// Simulated receipts stay exclusively in this in-memory ledger.
export async function rehearse() {
  const cases = fixtures(settings.size)
  const tasks = cases.map((c) => c.task)
  const panel = hash(tasks)
  const db = new BudgetLedger(':memory:')
  const { env, counts } = synthetic(panel)
  const factory = env.writer
  let launch = 0
  env.writer = async (effort, format) => {
    const index = launch++
    const writer = await factory(effort, format)
    const first = cases[index]
    return {
      ...writer,
      ask: async (text, ms) => {
        const turn = await writer.ask(text, ms)
        if (first) turn.response = JSON.stringify({ proof: first.proof, note: '' })
        return turn
      },
    }
  }
  env.check = async (t, proof) => {
    counts.checks++
    const i = tasks.indexOf(t)
    const source = sha(candidate(t, { kind: 'direct', proof }))
    const common = { source, target: t.statementHash, panel }
    if (proof === cases[i].proof) {
      const sites = [{ line: 1, column: 2, last: 1 }]
      if (i % 3) sites.push({ line: 2, column: 1, last: 2 })
      return { ...common, ok: false, sites, log: 'synthetic rejection' }
    }
    assert(proof.includes('trivial') && !proof.includes('fail'))
    const log = "'candidate' does not depend on any axioms"
    return {
      ...common,
      ok: true,
      log,
      receipt: { kind: 'miniF2F', source, worker: contestWorkerHash, pins: versions, audit: log },
    }
  }
  try {
    const r = await run(db, tasks, 'dry', panel, env)
    assert.deepEqual(r, await run(db, tasks, 'dry', panel))
    assert.deepEqual(counts, { writers: 42, closed: 42, checks: 66 })
    assert.equal(r.stop, 'complete')
    assert.equal(r.peak, 3)
    assert.equal(r.comparison.changes, 6)
    for (const arm of Object.values(r.comparison.arm)) {
      assert.equal(arm.verified, 18)
      assert.equal(arm.used.calls, 36)
    }
    return { ...counts, peak: r.peak, providerCalls: 0 }
  } finally {
    db.close()
  }
}
async function main() {
  const [mode, arg, ...rest] = process.argv.slice(2)
  assert(!rest.length)
  if (mode === 'rehearse' && !arg) return rehearse()
  assert((mode === '--live' && arg) || (!arg && (mode === 'seal' || mode === 'audit')))
  const { spec, tasks } = inputs()
  const panel = { tasks, digest: spec.panel, candidates: tasks.length }
  if (mode === 'seal') {
    const environment = machine()
    assert(await signedIn())
    ;(await openSession(settings.effort, settings.format)).close()
    const dry = await rehearse()
    const tested = await controls()
    const checked = await preflight(panel)
    assert.deepEqual(machine(), environment)
    const plan = { spec, environment, dry, tested, checked, created: Date.now() }
    save('plan', plan)
    return { digest: hash(plan), count: tasks.length, dry, tested, preflight: checked.checked }
  }
  const plan = load('plan'),
    scope = hash(plan)
  assert.deepEqual(plan.spec, spec)
  assert.deepEqual(plan.dry, { writers: 42, closed: 42, checks: 66, peak: 3, providerCalls: 0 })
  assert.deepEqual(plan.tested, { position: 1, legacy: 1, accepted: 1, abstained: 1 })
  assert(
    plan.checked.digest === spec.panel &&
      plan.checked.checked === settings.size &&
      plan.checked.receipt.worker === spec.worker,
  )
  assert.deepEqual(plan.checked.receipt.pins, versions)
  const before = () => {
    assert.equal(hash(load('plan')), scope)
    assert.deepEqual(machine(), plan.environment)
  }
  if (mode === '--live') {
    assert.equal(scope, arg)
    before()
    assert(await signedIn())
    save('started', { scope, at: Date.now() })
  }
  const started = load('started')
  assert(started.scope === scope && started.at >= plan.created)
  const db = new BudgetLedger(dir + 'ledger.sqlite')
  const replay = () => run(db, tasks, scope, spec.panel)
  try {
    if (mode === '--live') {
      const result = await run(db, tasks, scope, spec.panel, {
        before,
        writer: openSession,
        check: boundChecker(panel),
        progress: (e) => console.error(JSON.stringify(e)),
      })
      assert.deepEqual(result, await replay())
      save('report', result)
    }
    const report = await replay()
    assert(db.events(settings.id)[0].time >= started.at)
    assert.deepEqual(report, load('report'))
    return report
  } finally {
    db.close()
  }
}
if (import.meta.main) console.log(JSON.stringify(await main(), null, 2))
