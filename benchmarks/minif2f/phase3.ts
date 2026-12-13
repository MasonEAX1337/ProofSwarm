import assert from 'node:assert/strict'
import { constants, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { requestJSON, signedIn } from '../../server/adapters.ts'
import { proofSchema } from '../../server/proofs.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { candidate } from './verify.ts'
import { controls } from './cli.ts'
import { machine } from './phase2.ts'
import { hash } from './panel.ts'
import { contest, preflight, checkDirect, seed } from './contest.ts'
import { prompt } from './comparison.ts'
import { conduct, reconstruct, settings, quarantine } from './prospective.ts'
import { pathProbability } from './evidence.ts'

const original = resolve('.data/phase3/confirmation')
const suffix = process.argv[2] === '--suffix'
const dir = suffix ? resolve('.data/phase3/suffix') : original
const read = (file: string) => JSON.parse(readFileSync(resolve(dir, file + '.json'), 'utf8'))
const save = (file: string, data: unknown) =>
  writeFileSync(resolve(dir, file + '.json'), JSON.stringify(data, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
function assignment() {
  const { tasks, digest, prior } = contest()
  return {
    settings,
    prior,
    seed,
    digest,
    worker: contestWorkerHash,
    targets: tasks.map((task) => ({
      target: task.statementHash,
      family: sha(task.family),
      stratum: task.stratum,
      first: sha(prompt({ task, role: 'probe' })),
    })),
  }
}
function interrupted() {
  const { tasks, digest } = contest()
  const plan = JSON.parse(readFileSync(resolve(original, 'plan.json'), 'utf8'))
  const started = JSON.parse(readFileSync(resolve(original, 'started.json'), 'utf8'))
  assert.equal(started.digest, hash(plan))
  assert.deepEqual(plan.spec, assignment())
  const db = new BudgetLedger(resolve(original, 'ledger.sqlite'))
  try {
    return quarantine(
      tasks,
      db.events(settings.campaign),
      started.digest,
      digest,
      readFileSync(resolve(original, '../memory.events'), 'utf8'),
    )
  } finally {
    db.close()
  }
}
async function main() {
  const [cmd, arg, ...extra] = process.argv.slice(suffix ? 3 : 2)
  assert(!extra.length)
  const { tasks: pool, digest: panel } = contest()
  const opening = suffix ? interrupted() : undefined
  const tasks = pool.slice(opening?.seen ?? 0)
  const base = assignment()
  const spec = opening ? { ...base, opening, targets: base.targets.slice(opening.seen) } : base
  if (cmd === 'inspect' && opening && !arg)
    return { opening, eligible: tasks.length, assignment: hash(spec) }
  if (cmd === 'preflight' && !arg) return preflight()
  if (cmd === 'rehearse' && !arg) {
    const db = new BudgetLedger(':memory:')
    try {
      const fake = hash(spec)
      const result = await conduct(tasks, db, fake, panel, {
        before: () => {},
        generate: async () => ({
          response: JSON.stringify({ proof: 'skip', note: '' }),
          metadata: { tokens: 10 },
        }),
        check: async (task, proof) => ({
          ok: false,
          log: 'synthetic',
          panel,
          target: task.statementHash,
          source: sha(candidate(task, { kind: 'direct', proof })),
        }),
      })
      const checked = await reconstruct(tasks, db.events(settings.campaign), fake, panel)
      assert.equal(result.tip, checked.tip)
      assert.equal(result.stop, 'low_yield')
      return {
        assignment: fake,
        panel,
        eligible: tasks.length,
        prior: spec.prior,
        synthetic: true,
        stop: result.stop,
        simulatedCalls: result.physical.calls,
        providerCalls: 0,
        twoSidedRiskBound: pathProbability(0.5),
      }
    } finally {
      db.close()
    }
  }
  if (cmd === 'seal' && !arg) {
    const environment = machine()
    const check = await preflight()
    assert.equal(check.digest, panel)
    const tested = await controls()
    assert(await signedIn(), 'ChatGPT login required')
    assert.deepEqual(machine(), environment)
    const plan = { spec, environment, check, controls: tested, created: Date.now() }
    mkdirSync(resolve('.data/phase3'), { recursive: true, mode: 0o700 })
    mkdirSync(dir, { mode: 0o700 })
    save('plan', plan)
    return {
      digest: hash(plan),
      assignment: hash(spec),
      checked: check.checked,
      controls: tested,
      settings,
    }
  }
  if (!(cmd === 'audit' && !arg) && !(cmd === '--live' && arg))
    throw Error('Expected preflight, rehearse, seal, --live <digest> or audit')
  const plan = read('plan'),
    digest = hash(plan)
  assert.deepEqual(spec, plan.spec)
  assert.equal(plan.check.digest, panel)
  assert.equal(plan.check.checked, pool.length)
  assert.deepEqual(plan.controls, { accepted: 2, rejected: 2 })
  const dbPath = resolve(dir, 'ledger.sqlite')
  if (cmd === 'audit') {
    assert.equal(read('started').digest, digest)
    const db = new BudgetLedger(dbPath)
    try {
      const checked = await reconstruct(tasks, db.events(settings.campaign), digest, panel, opening)
      assert.deepEqual(read('report'), checked)
      return checked
    } finally {
      db.close()
    }
  }
  assert.equal(arg, digest, 'Incorrect seal')
  const before = () => {
    assert.equal(hash(read('plan')), digest, 'Changed plan')
    assert.deepEqual(machine(), plan.environment, 'Changed environment')
  }
  before()
  assert(await signedIn(), 'ChatGPT login required')
  if (opening) {
    assert.deepEqual(interrupted(), opening)
    copyFileSync(resolve(original, 'ledger.sqlite'), dbPath, constants.COPYFILE_EXCL)
  }
  save('started', { digest, at: Date.now() })
  const db = new BudgetLedger(dbPath)
  try {
    const result = await conduct(
      tasks,
      db,
      digest,
      panel,
      {
        before,
        generate: (text, ms) => requestJSON(text, proofSchema, settings.model, ms, settings.effort),
        check: (t, proof, ms) => checkDirect(t, proof, ms, !!opening),
        progress: (value) => console.error(JSON.stringify({ ...value, at: Date.now() })),
      },
      opening,
    )
    const checked = await reconstruct(tasks, db.events(settings.campaign), digest, panel, opening)
    assert.equal(checked.tip, result.tip)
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
