import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { signedIn } from '../../server/adapters.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { config, route, run, schedule } from './diagnostic-study.ts'
import { controls } from './diagnostic-controls.ts'
import { boundChecker } from './escalation-panel.ts'
import { hash } from './panel.ts'
import { machine } from './phase2.ts'
import { fixtures, synthetic } from './phase12.ts'
import { archive } from './targeted-panel.ts'
import { openSession, schemaHash } from './submissions.ts'

const dir = '.data/phase13/'
const read = (path: string) => readFileSync(path, 'utf8')
const load = (name: string) => JSON.parse(read(dir + name + '.json'))
function save(name: string, value: unknown) {
  writeFileSync(dir + name + '.json', JSON.stringify(value, null, 2) + '\n', {
    flag: 'wx',
    flush: true,
    mode: 0o600,
  })
}

export async function rehearse() {
  const cases = fixtures(18)
  const panel = hash(cases)
  const db = new BudgetLedger(':memory:')
  try {
    const { env, counts } = synthetic(panel)
    const data = await run(db, cases, 'dry', panel, 10, env)
    assert.deepEqual(data, await run(db, cases, 'dry', panel, 10))
    assert(
      data.peak === 3 &&
        data.stop === 'closed' &&
        data.comparison.neither === 12 &&
        data.physical.tokens === 2880,
    )
    assert.deepEqual(counts, { writers: 24, closed: 24, checks: 24 })
    return { ...counts, peak: data.peak, providerCalls: 0 }
  } finally {
    db.close()
  }
}

export function inputs() {
  const t0 = performance.now()
  const { parents, spec: source } = archive()
  const frozen = JSON.parse(read('.data/phase12/sources.json'))
  // Scanner implementation may change. Reconcile the full ordered archive,
  // environmental pins, filters and exclusions against the original manifest.
  assert.deepEqual({ ...source, files: frozen.files }, frozen)
  const begin = performance.now()
  const { cases, hits, scanned, families } = route(parents)
  const ms = Math.max(1, Math.ceil(performance.now() - begin))
  const registration = read(dir + 'registration.md')
  const selection = sha(read(dir + 'selection.md'))
  assert(
    registration.endsWith(read('docs/diagnostic-repair.md')) &&
      registration.includes(selection + '  ' + dir + 'selection.md'),
  )
  const assignment = schedule(cases).map(({ c, order, prompts }) => ({
    source: c.source,
    order,
    prompts,
  }))
  const spec = {
    config,
    registration: sha(registration),
    selection,
    worker: contestWorkerHash,
    versions,
    source: hash(frozen),
    screen: { scanned, hits: hits.length, digest: hash(hits), families },
    panel: hash(cases),
    schema: schemaHash(config.format),
    assignment,
  }
  return { spec, cases, hits, ms, loadMs: Math.ceil(begin - t0) }
}

async function main() {
  const [mode, arg, ...rest] = process.argv.slice(2)
  assert(!rest.length)
  if (mode === 'rehearse' && !arg) return rehearse()
  assert((mode === '--live' && arg) || (!arg && (mode === 'seal' || mode === 'audit')))
  const { spec, cases, hits, ms, loadMs } = inputs()
  const { panel } = spec
  if (mode === 'seal') {
    const environment = machine()
    assert(await signedIn())
    ;(await openSession(config.effort, config.format)).close()
    const dry = await rehearse()
    const tested = await controls()
    assert.deepEqual(machine(), environment)
    const plan = { spec, environment, ms, loadMs, dry, tested, created: Date.now() }
    save('selection', { cases, hits })
    save('plan', plan)
    return { digest: hash(plan), cases: cases.length, ms, loadMs, screen: spec.screen, dry, tested }
  }
  const plan = load('plan'),
    scope = hash(plan)
  assert.deepEqual(plan.spec, spec)
  assert.deepEqual(load('selection'), { cases, hits })
  assert.deepEqual(plan.tested, { position: 1, legacy: 1, accepted: 1, abstained: 1 })
  assert.deepEqual(plan.dry, { writers: 24, closed: 24, checks: 24, peak: 3, providerCalls: 0 })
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
  const replay = () => run(db, cases, scope, panel, plan.ms)
  try {
    if (mode === '--live') {
      const outcome = await run(db, cases, scope, panel, plan.ms, {
        before,
        writer: openSession,
        check: boundChecker({ tasks: cases.map((c) => c.task), digest: panel }),
        progress: (e) => console.error(JSON.stringify(e)),
      })
      assert.deepEqual(await replay(), outcome)
      save('report', outcome)
    }
    const report = await replay()
    assert(db.events(config.id)[0].time >= started.at)
    assert.deepEqual(report, load('report'))
    return report
  } finally {
    db.close()
  }
}
if (import.meta.main) console.log(JSON.stringify(await main(), null, 2))
