import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { signedIn } from '../../server/adapters.ts'
import { contestWorkerHash, theoremNames } from '../../server/mathlib.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { config, select, run, schedule } from './retrieval-study.ts'
import {
  catalog,
  checks,
  fetchTypes,
  rank,
  repairText,
  shortlist,
  signatures,
  testCatalog,
} from './premises.ts'
import { boundChecker } from './escalation-panel.ts'
import { hash } from './panel.ts'
import { machine } from './phase2.ts'
import { fixtures, synthetic } from './phase12.ts'
import { archive, type Parent } from './targeted-panel.ts'
import { openSession, schemaHash } from './submissions.ts'

const dir = '.data/phase15/'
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
  const cases = fixtures(18).map((p) => ({
    ...p,
    name: 'Nat.add_com',
    suggestions: [{ name: 'Nat.add_comm', signature: 'Nat.add_comm (n m : ℕ) : n + m = m + n' }],
  }))
  const panel = hash(cases)
  const db = new BudgetLedger(':memory:')
  try {
    const { env, counts } = synthetic(panel)
    const data = await run(db, cases, 'dry', panel, 10, env)
    assert.deepEqual(data, await run(db, cases, 'dry', panel, 10))
    assert(
      data.peak === 3 &&
        data.stop === 'no-solves' &&
        data.comparison.neither === 12 &&
        data.physical.tokens === 2880,
    )
    assert.deepEqual(counts, { writers: 24, closed: 24, checks: 24 })
    return { ...counts, peak: data.peak, providerCalls: 0 }
  } finally {
    db.close()
  }
}

function prior(n: number) {
  const base = '.data/phase' + n + '/'
  const data = read(base + 'material.json')
  const digest = sha(data)
  assert(
    read(base + 'SHA256SUMS')
      .split('\n')
      .some((line) => line === digest + '  material.json' || line === digest + '  ./material.json'),
  )
  const cases: Parent[] = JSON.parse(data).cases
  assert.equal(hash(cases), JSON.parse(read(base + 'plan.json')).spec.panel)
  return cases.map((c) => c.task.family)
}
export async function inputs(build = false) {
  const t0 = performance.now()
  const { parents, spec: archiveSpec } = archive('reference')
  const exclusions = [...new Set([...prior(12), ...prior(13)])].sort()
  const registration = read(dir + 'registration.md'),
    selection = sha(read(dir + 'selection.md'))
  assert(
    registration.endsWith(read('docs/mathlib-retrieval.md')) &&
      registration.includes(selection + '  ' + dir + 'selection.md'),
  )
  const t1 = performance.now()
  const { selected, ...screen } = select(parents, new Set(exclusions))
  assert(selected.length >= config.minimum)
  const inventory: string = build ? await theoremNames() : load('inventory')
  const names = catalog(inventory)
  assert(names.length > 200000)
  const t2 = performance.now()
  const order = rank(
    names,
    selected.map((p) => ({ name: p.name, statement: p.task.statement })),
  )
  const tests = [...new Set(order.flat())]
  const request = sha(checks(tests))
  const t3 = performance.now()
  const output = build ? await fetchTypes(tests) : load('types')
  const types = signatures(tests, output)
  const cases = selected.map((p, i) => ({ ...p, suggestions: shortlist(order[i], types) }))
  assert(cases.every((c) => c.suggestions.length > 0))
  const queue = schedule(cases)
  const material = {
    cases,
    inputs: queue.map(({ c }) => [repairText(c, 'retrieval'), repairText(c, 'whole')]),
  }
  const t4 = performance.now()
  const times = [t1 - t0, t2 - t1, t3 - t2, t4 - t3].map((t) => Math.ceil(t))
  const ms = times[1] + times[2] + times[3]
  const spec = {
    config,
    registration: sha(registration),
    selection,
    worker: contestWorkerHash,
    versions,
    source: hash(archiveSpec),
    excluded: hash(exclusions),
    screen,
    catalog: {
      code: sha(read('benchmarks/minif2f/premises.lean')),
      digest: sha(inventory),
      count: names.length,
      request,
      response: hash(output),
      tested: tests.length,
      retained: types.size,
    },
    panel: hash(cases),
    schema: schemaHash(config.format),
    assignment: queue.map(({ c, order, prompts }) => ({ source: c.source, order, prompts })),
  }
  if (build) {
    assert(ms > 0 && ms <= config.screenLimit)
    save('inventory', inventory)
    save('types', output)
  }
  return { spec, material, ms, times, names }
}
async function main() {
  const [mode, arg, ...rest] = process.argv.slice(2)
  assert(!rest.length)
  if (mode === 'rehearse' && !arg) return rehearse()
  if (mode === 'controls' && !arg) return testCatalog(catalog(await theoremNames()))
  assert((mode === '--live' && arg) || (!arg && (mode === 'seal' || mode === 'audit')))

  const environment = mode === 'seal' ? machine() : null
  const { spec, material, ms, times, names } = await inputs(mode === 'seal')
  const { panel } = spec,
    { cases } = material
  if (mode === 'seal') {
    assert(await signedIn())
    ;(await openSession(config.effort, config.format)).close()
    const dry = await rehearse()
    const tested = await testCatalog(names)
    assert.deepEqual(machine(), environment)
    const plan = { spec, environment, ms, times, dry, tested, created: Date.now() }
    save('material', material)
    save('plan', plan)
    return { digest: hash(plan), cases: cases.length, ms, times, screen: spec.screen, dry, tested }
  }
  const plan = load('plan'),
    scope = hash(plan)
  assert.deepEqual(plan.spec, spec)
  assert.deepEqual(load('material'), material)
  assert.equal(plan.ms, plan.times[1] + plan.times[2] + plan.times[3])
  assert.equal(plan.tested.count, names.length)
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
