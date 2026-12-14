import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { signedIn } from '../../server/adapters.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { controls } from './cli.ts'
import { machine } from './phase2.ts'
import { preflight, examBand } from './escalation-panel.ts'
import { thirdPanel, mathControls } from './third-panel.ts'
import { difficultyChecker, difficultyPanel, exposedCount } from './difficulty-panel.ts'
import { auditScreen, runScreen, protocol, ratedPrompt } from './difficulty-study.ts'
import { openSession, schemaHash } from './submissions.ts'
import { prompt } from './comparison.ts'
import { candidate } from './verify.ts'
import { hash } from './panel.ts'
import type { Environment } from './budget-study.ts'
import { boundary, type Recovery } from './difficulty-recovery.ts'
import { auditParallel, runParallel, schedule, checkpoint } from './difficulty-parallel.ts'

const dir = resolve('.data/phase7/comparison')
const read = (name: string) => JSON.parse(readFileSync(resolve(dir, name + '.json'), 'utf8'))
function save(name: string, obj: unknown) {
  writeFileSync(resolve(dir, name + '.json'), JSON.stringify(obj, null, 2) + '\n', {
    mode: 0o600,
    flush: true,
    flag: 'wx',
  })
}
const panel = difficultyPanel()
const { tasks, digest } = panel
const spec = {
  protocol,
  digest,
  worker: contestWorkerHash,
  targets: tasks.map((t) => ({
    target: t.statementHash,
    band: examBand(t),
    family: sha(t.family),
    packet: sha(ratedPrompt(t)),
    original: sha(prompt({ task: t, role: 'probe' })),
  })),
}
const assignment = hash(spec)
// Include the interrupted exposure. Never depend on a researcher-edited
// list of previously offered targets or execute private code.
function history() {
  const raw = execFileSync(process.execPath, ['benchmarks/minif2f/phase6.ts', 'inspect'], {
    encoding: 'utf8',
  })
  assert.equal(raw, readFileSync(resolve(dir, '../../phase6/result.json'), 'utf8'))
  const prior = JSON.parse(raw)
  const exposed = [
    ...prior.rows.map((r: { target: string }) => r.target),
    prior.interruption.target,
  ]
  assert.deepEqual(
    exposed,
    thirdPanel()
      .tasks.slice(0, exposedCount)
      .map((t) => t.statementHash),
  )
  return {
    prior: prior.tip,
    exposed: hash(exposed),
    registration: sha(readFileSync(resolve(dir, '../preregistration.md'))),
  }
}
async function rehearsal(parallel = false) {
  const db = new BudgetLedger(':memory:')
  let workers = 0,
    turns = 0
  try {
    const io: Environment = {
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
            response: JSON.stringify({
              proof: 'simp',
              note: '',
              ...(format === 'rated' ? { route: 'partial' } : {}),
            }),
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
    }
    if (parallel) {
      let offers = 0
      await assert.rejects(
        runScreen(tasks, db, assignment, digest, {
          ...io,
          progress: () => {
            offers++
          },
          before: () => {
            if (offers === schedule.after) throw Error('checkpoint')
          },
        }),
        /checkpoint/,
      )
      const next = new BudgetLedger(':memory:')
      try {
        const transition = {
          prefix: db.events(protocol.campaign),
          scope: assignment,
          panel: digest,
          seal: hash(schedule),
        }
        const tip = await runParallel(tasks, next, transition, io)
        const r = await auditParallel(tasks, next, transition)
        assert.equal(r.tip, tip)
        assert.equal(r.peak, schedule.lanes)
        assert.equal(r.physical.calls, 200)
        assert.equal(r.stop, 'no_retained_win')
        return {
          assignment,
          digest,
          synthetic: true,
          providerCalls: 0,
          stop: r.stop,
          workers,
          turns,
          peak: r.peak,
        }
      } finally {
        next.close()
      }
    }
    const tip = await runScreen(tasks, db, assignment, digest, io)
    const r = await auditScreen(tasks, db.events(protocol.campaign), assignment, digest)
    assert.equal(tip, r.tip)
    assert.equal(r.stop, 'no_retained_win')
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
  if (cmd === 'rehearse-parallel' && !arg) return rehearsal(true)
  if (cmd === 'seal' && !arg) {
    const environment = machine(),
      exposure = history()
    assert(await signedIn())
    for (const level of ['medium', 'xhigh'] as const) (await openSession(level, 'attempt')).close()
    ;(await openSession('medium', 'original')).close()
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
    return { digest: hash(plan), assignment, checked: checked.checked, tested, algebra, protocol }
  }
  assert(
    (['inspect', 'audit', 'seal-parallel', 'seal-recovery', 'seal-quarantine'].includes(cmd) &&
      !arg) ||
      (['--live', '--parallel', '--continue', '--finish'].includes(cmd) && arg),
    'Use rehearse, seal, --live <digest>, rehearse-parallel, seal-parallel, --parallel <digest>, seal-recovery, --continue <digest>, seal-quarantine, --finish <digest>, audit or inspect',
  )
  const plan = read('plan'),
    scope = hash(plan)
  assert.deepEqual(plan.spec, spec)
  assert.deepEqual(plan.exposure, history())
  assert.equal(plan.checked.digest, digest)
  assert.equal(plan.checked.checked, tasks.length)
  assert.deepEqual(plan.tested, { accepted: 2, rejected: 2 })
  assert.deepEqual(plan.algebra, { accepted: 1, rejected: 1 })
  const file = resolve(dir, 'ledger.sqlite')
  if (
    cmd === 'seal-parallel' ||
    cmd === 'seal-recovery' ||
    cmd === 'seal-quarantine' ||
    cmd === '--finish' ||
    cmd === '--continue' ||
    cmd === '--parallel' ||
    (cmd === 'audit' && existsSync(resolve(dir, 'parallel.json')))
  ) {
    assert.equal(read('started').digest, scope)
    const initial = new BudgetLedger(file)
    const prefix = initial.events(protocol.campaign)
    initial.close()
    const verified = await checkpoint(tasks, prefix, scope, digest)
    const freeze = {
      scope,
      tip: verified.tip,
      entries: prefix.length,
      schedule,
      registration: sha(readFileSync(resolve(dir, '../parallel.md'))),
    }
    if (cmd === 'seal-parallel') {
      const environment = machine()
      assert.deepEqual({ ...environment, git: plan.environment.git }, plan.environment)
      assert(await signedIn())
      const change = { freeze, environment, at: Date.now() }
      assert(change.at >= prefix.at(-1)!.time)
      save('parallel', change)
      return { seal: hash(change), freeze, physical: verified.physical, offers: verified.offers }
    }
    const amendment = read('parallel'),
      seal = hash(amendment)
    assert.deepEqual(freeze, amendment.freeze)
    assert.deepEqual({ ...amendment.environment, git: plan.environment.git }, plan.environment)
    const path = resolve(dir, 'parallel.sqlite')
    let recovery: Recovery | undefined
    let environment = amendment.environment
    if (
      cmd === 'seal-recovery' ||
      cmd === 'seal-quarantine' ||
      cmd === '--finish' ||
      cmd === '--continue' ||
      (cmd === 'audit' && existsSync(resolve(dir, 'recovery.json')))
    ) {
      assert.equal(read('parallel-started').seal, seal)
      const db = new BudgetLedger(path)
      try {
        const frozen = cmd === 'seal-recovery' ? undefined : read('recovery')
        const anchor = boundary(db, tasks, [read('../check-1'), read('../check-2')], frozen?.count)
        const binding = {
          seal,
          count: anchor.count,
          archive: hash(anchor),
          registration: sha(readFileSync(resolve(dir, '../recovery.md'))),
        }
        if (!frozen) {
          const current = machine()
          assert.deepEqual({ ...current, git: environment.git }, environment)
          assert(await signedIn())
          const item = { ...binding, environment: current, at: Date.now() }
          assert(item.at >= anchor.earliest)
          save('recovery', item)
          return {
            seal: hash(item),
            matched: anchor.matched,
            diagnosticMs: anchor.diagnosticMs,
            entries: anchor.count,
          }
        }
        assert.deepEqual(frozen, { ...binding, environment: frozen.environment, at: frozen.at })
        assert(frozen.at >= anchor.earliest)
        assert.deepEqual({ ...frozen.environment, git: environment.git }, environment)
        recovery = { anchor, seal: hash(frozen) }
        environment = frozen.environment
        if (cmd === 'audit') assert.equal(read('continued').seal, recovery.seal)
      } finally {
        db.close()
      }
    }
    let quarantine: Recovery | undefined
    if (
      cmd === 'seal-quarantine' ||
      cmd === '--finish' ||
      (cmd === 'audit' && existsSync(resolve(dir, 'quarantine.json')))
    ) {
      assert(recovery && read('continued').seal === recovery.seal)
      const db = new BudgetLedger(path)
      try {
        const frozen = cmd === 'seal-quarantine' ? undefined : read('quarantine')
        const anchor = boundary(
          db,
          tasks,
          [read('../second-1'), read('../second-2')],
          frozen?.count,
          true,
        )
        const binding = {
          seal: recovery.seal,
          count: anchor.count,
          archive: hash(anchor),
          registration: sha(readFileSync(resolve(dir, '../quarantine.md'))),
        }
        if (!frozen) {
          const current = machine()
          assert.deepEqual({ ...current, git: environment.git }, environment)
          assert(await signedIn())
          const item = { ...binding, environment: current, at: Date.now() }
          assert(item.at >= anchor.earliest)
          save('quarantine', item)
          return {
            seal: hash(item),
            matched: anchor.matched,
            diagnosticMs: anchor.diagnosticMs,
            entries: anchor.count,
            unavailable: anchor.unavailable,
          }
        }
        assert.deepEqual(frozen, { ...binding, environment: frozen.environment, at: frozen.at })
        assert(frozen.at >= anchor.earliest)
        assert.deepEqual({ ...frozen.environment, git: environment.git }, environment)
        quarantine = { anchor, seal: hash(frozen) }
        environment = frozen.environment
        if (cmd === 'audit') assert.equal(read('finishing').seal, quarantine.seal)
      } finally {
        db.close()
      }
    }
    const transition = { prefix, scope, panel: digest, seal, recovery, quarantine }
    if (cmd === 'audit') {
      assert.equal(read('parallel-started').seal, seal)
      const db = new BudgetLedger(path)
      try {
        const result = await auditParallel(tasks, db, transition)
        assert.deepEqual(result, read('report'))
        return result
      } finally {
        db.close()
      }
    }
    assert.equal(arg, quarantine?.seal ?? recovery?.seal ?? seal)
    const before = () => {
      assert.equal(hash(read('plan')), scope)
      assert.equal(hash(read('parallel')), seal)
      if (recovery) assert.equal(hash(read('recovery')), recovery.seal)
      if (quarantine) assert.equal(hash(read('quarantine')), quarantine.seal)
      assert.deepEqual(machine(), environment)
    }
    before()
    assert(await signedIn())
    const check = difficultyChecker()
    save(quarantine ? 'finishing' : recovery ? 'continued' : 'parallel-started', {
      seal: arg,
      at: Date.now(),
    })
    const db = new BudgetLedger(path)
    try {
      const tip = await runParallel(tasks, db, transition, {
        before,
        writer: openSession,
        check,
        progress: (event) => console.error(JSON.stringify({ ...event, at: Date.now() })),
      })
      const result = await auditParallel(tasks, db, transition)
      assert.equal(result.tip, tip)
      save('report', result)
      return result
    } finally {
      db.close()
    }
  }
  if (cmd === 'audit' || cmd === 'inspect') {
    assert.equal(read('started').digest, scope)
    const db = new BudgetLedger(file)
    try {
      const report = await auditScreen(
        tasks,
        db.events(protocol.campaign),
        scope,
        digest,
        cmd === 'inspect',
      )
      if (cmd === 'audit') assert.deepEqual(report, read('report'))
      return report
    } finally {
      db.close()
    }
  }
  assert.equal(cmd, '--live')
  assert.equal(arg, scope)
  const before = () => {
    assert.equal(hash(read('plan')), scope)
    assert.deepEqual(machine(), plan.environment)
  }
  before()
  assert(await signedIn())
  const check = difficultyChecker()
  save('started', { digest: arg, at: Date.now() })
  const db = new BudgetLedger(file)
  try {
    const tip = await runScreen(tasks, db, scope, digest, {
      before,
      writer: openSession,
      check,
      progress: (event) => console.error(JSON.stringify({ ...event, at: Date.now() })),
    })
    const report = await auditScreen(tasks, db.events(protocol.campaign), scope, digest)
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
