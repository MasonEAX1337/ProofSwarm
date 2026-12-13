import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { constants, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { signedIn } from '../../server/adapters.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { packet, controls } from './cli.ts'
import { contest } from './contest.ts'
import { machine } from './phase2.ts'
import { scalingPanel, scalingCheck, scalingPreflight } from './scaling-panel.ts'
import { study, conductStudy, auditStudy, inspectInterruption } from './budget-study.ts'
import { candidate } from './verify.ts'
import { writerProcess, type Effort } from './threads.ts'
import { hash, conflict } from './panel.ts'
const original = resolve('.data/phase4/comparison')
const suffix = process.argv[2] === '--unused'
const dir = suffix ? resolve('.data/phase4/unused') : original
const read = (file: string) => JSON.parse(readFileSync(resolve(dir, file + '.json'), 'utf8'))
const save = (file: string, o: unknown) =>
  writeFileSync(resolve(dir, file + '.json'), JSON.stringify(o, null, 2) + '\n', {
    flag: 'wx',
    flush: true,
    mode: 0o600,
  })
const { tasks, digest } = scalingPanel()
const spec = {
  study,
  digest,
  worker: contestWorkerHash,
  targets: tasks.map((t) => ({
    target: t.statementHash,
    family: sha(t.family),
    source: t.stratum,
    packet: hash(packet(t)),
  })),
}
const assignment = hash(spec)

// Require the recorded exposure history at sealing. Never infer unused
// families from a partial output or a count typed by the operator.
function exposure() {
  const prior = JSON.parse(
    execFileSync(process.execPath, ['benchmarks/minif2f/phase3.ts', '--suffix', 'audit'], {
      encoding: 'utf8',
    }),
  )
  const opening = JSON.parse(readFileSync('.data/phase3/suffix/plan.json', 'utf8')).spec.opening
  const previous = contest().tasks
  const used = previous.slice(0, opening.seen + prior.rows.length)
  assert.deepEqual(
    used.slice(opening.seen).map((t) => t.statementHash),
    prior.rows.map((r: { target: string }) => r.target),
  )
  assert(
    !tasks.some((t) => used.some((x) => conflict(x, t))),
    'Previous proposal on a study family',
  )
  return { tip: prior.tip, exposed: hash(used.map((t) => t.statementHash)) }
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
async function inspectOpening() {
  const load = (s: string) => JSON.parse(readFileSync(resolve(original, s + '.json'), 'utf8'))
  const plan = load('plan'),
    scope = hash(plan)
  assert.deepEqual(plan.spec, spec)
  assert.equal(scope, load('started').digest)
  assert.deepEqual(plan.history, exposure())
  const db = new BudgetLedger(resolve(original, 'ledger.sqlite'))
  try {
    return await inspectInterruption(tasks, db.events(study.campaign), scope, digest, [
      load('../classify'),
      load('../recheck'),
    ])
  } finally {
    db.close()
  }
}
async function main() {
  const [cmd, arg, ...extra] = process.argv.slice(suffix ? 3 : 2)
  assert(!extra.length)
  const review = suffix ? await inspectOpening() : undefined
  const opening = review?.opening
  if (cmd === 'inspect' && review && !arg) return review
  if (cmd === 'rehearse' && !arg) {
    assert(!suffix)
    const db = new BudgetLedger(':memory:')
    let workers = 0,
      turns = 0
    try {
      const result = await conductStudy(tasks, db, assignment, digest, {
        before: () => {},
        writer: async (effort) => {
          const thread = sha('thread' + ++workers)
          let n = 0
          const counts = (n: number) => ({
            inputTokens: 8 * n,
            cachedInputTokens: 2 * n,
            outputTokens: 2 * n,
            reasoningOutputTokens: n,
            totalTokens: 10 * n,
          })
          return {
            close: () => {},
            ask: async () => ({
              thread,
              turn: sha('turn' + ++turns),
              response: JSON.stringify({ proof: 'skip', note: '' }),
              model: study.model,
              effort,
              usage: counts(1),
              cumulative: counts(++n),
            }),
          }
        },
        check: async (t, proof) => ({
          ok: false,
          log: 'synthetic',
          panel: digest,
          target: t.statementHash,
          source: sha(candidate(t, { kind: 'direct', proof })),
        }),
      })
      const check = await auditStudy(tasks, db.events(study.campaign), assignment, digest)
      assert.equal(result.tip, check.tip)
      assert.equal(check.stop, 'low_yield')
      return {
        assignment,
        digest,
        synthetic: true,
        providerCalls: 0,
        stop: check.stop,
        turns,
        workers,
      }
    } finally {
      db.close()
    }
  }
  if (cmd === 'seal' && !arg) {
    const environment = machine()
    const history = exposure()
    assert(await signedIn())
    for (const e of ['medium', 'xhigh'] as const) (await open(e)).close()
    const checked = await scalingPreflight()
    const tested = await controls()
    assert.deepEqual(tested, { accepted: 2, rejected: 2 })
    assert.deepEqual(machine(), environment)
    const plan = {
      spec,
      environment,
      history,
      checked,
      tested,
      ...(opening ? { opening } : {}),
      created: Date.now(),
    }
    mkdirSync(dir, { mode: 0o700 })
    save('plan', plan)
    return { digest: hash(plan), assignment, checked: checked.checked, tested, study }
  }
  if (!(cmd === '--live' && arg) && !(cmd === 'audit' && !arg))
    throw Error('Expected rehearse, seal, --live <digest> or audit')
  const plan = read('plan'),
    scope = hash(plan)
  assert.deepEqual(plan.spec, spec)
  assert.deepEqual(plan.opening, opening)
  assert.equal(plan.checked.digest, digest)
  assert.equal(plan.checked.checked, study.size)
  assert.deepEqual(plan.tested, { accepted: 2, rejected: 2 })
  assert.deepEqual(exposure(), plan.history)
  const path = resolve(dir, 'ledger.sqlite')
  if (cmd === 'audit') {
    assert.equal(read('started').digest, scope)
    const db = new BudgetLedger(path)
    try {
      const report = await auditStudy(tasks, db.events(study.campaign), scope, digest, opening)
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
  if (opening) copyFileSync(resolve(original, 'ledger.sqlite'), path, constants.COPYFILE_EXCL)
  save('started', { digest: scope, at: Date.now() })
  const db = new BudgetLedger(path)
  try {
    const run = await conductStudy(
      tasks,
      db,
      scope,
      digest,
      {
        before,
        writer: open,
        check: scalingCheck,
        progress: (event) => console.error(JSON.stringify({ ...event, at: Date.now() })),
      },
      opening,
    )
    const result = await auditStudy(tasks, db.events(study.campaign), scope, digest, opening)
    assert.equal(result.tip, run.tip)
    save('report', result)
    return result
  } finally {
    db.close()
  }
}
if (import.meta.main)
  try {
    console.log(JSON.stringify(await main(), null, 2))
  } catch (e) {
    console.error(e instanceof Error ? e.message.split('\n')[0] : 'Study failure')
    process.exitCode = 1
  }
