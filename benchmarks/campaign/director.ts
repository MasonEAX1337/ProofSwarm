import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { assertPinned, sha } from '../../verifier/official/pins.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { signedIn } from '../../server/adapters.ts'
import { runner } from '../../server/campaign/service.ts'
import { policy } from '../../server/campaign/capability-lean.ts'
import { root, read, retain } from '../../server/campaign/store.ts'
import { hash } from '../../server/campaign/manifest.ts'
import {
  audit,
  conduct,
  report,
  recoveryKey,
  type Plan,
  type IO,
} from '../../server/campaign/director.ts'
import {
  continuation,
  continuationKey,
  branchHistory,
  branchParent,
  familyKey,
  exactKey,
  exactParent,
  narrowKey,
  familyParent,
  branchKey,
  symbolicParent,
  structuralKey,
  structuralHistory,
  symbolicHistory,
  symbolicKey,
  structuralLedger,
  previous,
  verifyParent,
  parent,
} from '../../server/campaign/director-continuation.ts'
import { runCheck, preflight } from '../../server/campaign/ladder-lean.ts'
import { replayLog } from '../../server/campaign/ladder-recovery.ts'
import { writerProcess } from '../minif2f/threads.ts'
import { inventoryNames } from './solo-first.ts'
import { archive, regression } from './director-history.ts'
import { study, summaryCard, certificateQueries } from './structure-study.ts'
import { evaluateArchive } from './terminal-evaluation.ts'
import { fromShapes, verifyOffline } from './symbolic.ts'
import { checkBaseline, reviewBranches, finishReview } from './branch-review.ts'
import { divisorHistory, narrowHistory } from './divisor-history.ts'
import { independent } from './independent.ts'

const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
const args = process.argv.slice(2)
const prefix = args[0]
const narrow = prefix === 'narrow'
const exact = narrow || prefix === 'exact'
const families = exact || args[0] === 'families'
const branches = families || args[0] === 'branches'
const symbolic = branches || args[0] === 'symbolic'
const structural = symbolic || args[0] === 'structural'
const follow = structural || args[0] === 'continuation'
if (follow) args.shift()
const studies = new Map([
  ['narrow', narrowKey],
  ['exact', exactKey],
  ['families', familyKey],
  ['branches', branchKey],
  ['symbolic', symbolicKey],
  ['structural', structuralKey],
  ['continuation', continuationKey],
])
const key = studies.get(prefix) ?? recoveryKey
const dir = join(root, key),
  folder = join(root, 'checks', 'director-v2')
const drain = join(dir, 'stop.json')
function stop() {
  const r = report(db, key)
  assert(r.ledger && !r.closed && runner(db).owner() === key)
  retain(drain, { stop: true })
  return { draining: true }
}
const [command = 'status', argument, ...extra] = args
const seal = command === 'start' ? argument : undefined
const originalLimits = { calls: 5, tokens: 325000, seconds: 7200 }
const originalTotal = { calls: 20, tokens: 1300000, seconds: 28800 }
const version = () =>
  policy([
    'benchmarks/campaign/director.ts',
    'benchmarks/campaign/divisor-history.ts',
    'benchmarks/campaign/structure-study.ts',
    'benchmarks/campaign/symbolic.ts',
    'benchmarks/campaign/terminal-evaluation.ts',
    'benchmarks/campaign/branch-review.ts',
    'benchmarks/campaign/structure-control.ts',
    'benchmarks/campaign/director-history.ts',
    'benchmarks/campaign/solo-first.ts',
    'server/campaign/final-evaluation.ts',
    'server/campaign/manifest.ts',
    'benchmarks/campaign/independent.ts',
    'benchmarks/campaign/ladder-worker.ts',
    ...[
      'director',
      'director-continuation',
      'experiments',
      'structure',
      'terminal-strategy',
      'symbolic',
      'polynomial',
      'trials',
      'counterexample-search',
      'director-verify',
      'director-prompts',
      'director-evidence',
      'director-schema',
      'assembly',
      'ladder-lean',
      'ladder-recovery',
      'solo-first',
    ].map((s) => 'server/campaign/' + s + '.ts'),
  ])
const verify: IO['check'] = async (q, fresh) =>
  fresh ? independent(q, 'adaptive', true) : runCheck(q, 'adaptive', true)
const ask: IO['ask'] = async (format, text, deadline) => {
  const writer = writerProcess('xhigh', format, follow)
  try {
    await writer.open()
    const ms = deadline - Date.now()
    assert(ms > 0)
    return await writer.ask(text, ms)
  } finally {
    writer.close()
  }
}
function clean() {
  assert.equal(
    execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }),
    '',
    'Uncommitted files',
  )
}
function reviewedBranches() {
  const base = join(root, branchKey)
  const original = read(join(base, 'review-' + branchParent.replay + '.json'))
  assert.equal(hash(original), branchParent.review)
  assert.equal(original.ledger, branchParent.ledger)
  const review: ReturnType<typeof reviewBranches> = original.review
  const extra = finishReview(review)
  const evidence = { parent: branchParent, extra }
  const digest = hash(evidence)
  retain(join(folder, 'interval-' + digest + '.json'), evidence)
  return {
    digest,
    extra,
    calls: 0,
    completed: [...review.filter((x) => x.status === 'complete'), ...extra],
  }
}
async function run() {
  if (command === 'recover') {
    assert.equal(prefix, 'structural')
    const { recoverStructural } = await import('./structural-recovery.ts')
    return recoverStructural(verify)
  }
  const names = inventoryNames()
  const archived = archive(db, names)
  const { sealed } = archived
  assertPinned()
  let excludedThreads = archived.excludedThreads
  let scope: string | undefined
  let followup: ReturnType<typeof reviewedBranches> | undefined
  if (follow) {
    const base = join(root, recoveryKey)
    const original: Plan = read(join(base, 'manifest.json'))
    assert.deepEqual(original.cases, archived.cases)
    assert.deepEqual(original.excludedThreads, archived.excludedThreads)
    assert.deepEqual(read(join(base, 'events.json')), db.events(recoveryKey))
    excludedThreads = await verifyParent(
      db,
      original,
      read(join(base, 'interrupted-replay-' + parent.replay + '.json')),
      names,
    )
    if (structural) {
      const history = join(root, continuationKey)
      const prior: Plan = read(join(history, 'manifest.json'))
      assert.deepEqual(prior.excludedThreads, excludedThreads)
      assert.deepEqual(prior.cases, archived.cases.slice(2))
      assert.deepEqual(read(join(history, 'events.json')), db.events(continuationKey))
      excludedThreads = await structuralHistory(
        db,
        prior,
        read(join(history, 'replay-' + previous.replay + '.json')),
        names,
      )
      if (symbolic) {
        const last = join(root, structuralKey)
        assert.deepEqual(read(join(last, 'events.json')), db.events(structuralKey))
        excludedThreads = await symbolicHistory(
          db,
          read(join(last, 'manifest.json')),
          excludedThreads,
          names,
        )
      }
      if (branches) {
        const last = join(root, symbolicKey)
        assert.deepEqual(read(join(last, 'events.json')), db.events(symbolicKey))
        excludedThreads = await branchHistory(
          db,
          read(join(last, 'manifest.json')),
          read(join(last, 'replay-' + symbolicParent.replay + '.json')),
          excludedThreads,
          names,
        )
      }
      if (families) {
        const base = join(root, branchKey)
        assert.deepEqual(read(join(base, 'events.json')), db.events(branchKey))
        excludedThreads = await branchHistory(
          db,
          read(join(base, 'manifest.json')),
          read(join(base, 'replay-' + branchParent.replay + '.json')),
          excludedThreads,
          names,
          branchKey,
        )
        followup = reviewedBranches()
        assert(
          followup.extra.length === 3 && followup.extra.every((x) => x.status === 'complete'),
          'Offline review incomplete',
        )
      }
      if (exact) {
        const base = join(root, familyKey)
        assert.deepEqual(read(join(base, 'events.json')), db.events(familyKey))
        excludedThreads = await branchHistory(
          db,
          read(join(base, 'manifest.json')),
          read(join(base, 'replay-' + familyParent.replay + '.json')),
          excludedThreads,
          names,
          familyKey,
        )
      }
      if (narrow) {
        const base = join(root, exactKey)
        assert.deepEqual(read(join(base, 'events.json')), db.events(exactKey))
        excludedThreads = await branchHistory(
          db,
          read(join(base, 'manifest.json')),
          read(join(base, 'replay-' + exactParent.replay + '.json')),
          excludedThreads,
          names,
          exactKey,
        )
      }
      scope = prefix
    } else if (command === 'rehearse') scope = argument
    else if (command === 'start') {
      assert(seal && /^[0-9a-f]{64}$/.test(seal))
      scope = read(join(folder, seal + '.json')).plan.pins.scope
    } else scope = read(join(dir, 'manifest.json')).pins.scope
    assert(structural ? scope === prefix : scope === 'both' || scope === 'untouched')
  }
  const offline = structural ? study() : undefined
  if (branches && offline) checkBaseline(offline.survey)
  const ceiling = narrow
    ? { calls: 5, tokens: 325000, seconds: 5400 }
    : families
      ? { calls: 8, tokens: 520000, seconds: 7200 }
      : symbolic && !branches
        ? { calls: 4, tokens: 260000, seconds: 7200 }
        : { calls: 6, tokens: 390000, seconds: 7200 }
  const { cases, limits, total } = offline
    ? {
        cases: [{ target: archived.cases[3].target, cards: [summaryCard(offline)] }],
        limits: ceiling,
        total: ceiling,
      }
    : scope
      ? continuation(archived.cases, scope)
      : { cases: archived.cases, limits: originalLimits, total: originalTotal }
  if (followup) {
    const { completed } = followup
    assert.equal(completed.length, 9)
    cases[0].cards.push({
      id: 's2',
      mode: 'challenge',
      status: 'experiment',
      sources: [],
      feedback:
        'Independent numerical checks finished these previously truncated cases with no hits. This finite evidence does not prove an unbounded result. ' +
        JSON.stringify(completed.map(({ a, powers }) => ({ a, powers }))),
    })
  }
  const focus = narrow ? narrowHistory(cases[0].target) : undefined
  if (focus) cases[0].cards = focus.cards
  else if (exact) cases[0].cards.push(...divisorHistory(cases[0].target))
  const controls = archived.controls.filter((r) => cases.some((c) => c.target.id === r.check.id))
  const protocol = follow ? { protocol: 'phase-aware-v1' as const } : {}
  const structuralPolicy: Pick<
    Plan,
    'structural' | 'narrow' | 'families' | 'exact' | 'symbolic' | 'experiments'
  > | null = focus
    ? { structural: true as const, narrow: focus.objective }
    : offline
      ? {
          structural: true as const,
          ...(families ? { families: true as const } : {}),
          ...(exact ? { exact: true as const } : {}),
          ...(symbolic ? { symbolic: 2 } : {}),
          experiments: {
            requests: 8,
            work: 200000000,
            ...(branches ? { policy: 'adaptive-v1' as const, scope: 'branches' as const } : {}),
          },
        }
      : null
  const origin = offline
    ? {
        scope,
        parent,
        previous,
        survey: hash(offline),
        ...(symbolic ? { structuralLedger } : {}),
        ...(branches ? { symbolicParent } : {}),
        ...(followup ? { branchParent, interval: followup.digest } : {}),
        ...(exact ? { familyParent } : {}),
        ...(narrow ? { exactParent } : {}),
      }
    : follow
      ? { scope, parent }
      : {}
  const interrupted = command === 'audit-interrupted' || command === 'replay-interrupted'
  const replay = command === 'replay' || command === 'replay-interrupted'
  if (
    command === 'finish-review' ||
    command === 'audit' ||
    replay ||
    interrupted ||
    command === 'derive' ||
    command === 'evaluate'
  ) {
    const plan: Plan = read(join(dir, 'manifest.json'))
    if (follow) {
      assert.equal(plan.protocol, protocol.protocol)
      assert.deepEqual(plan.pins.parent, parent)
      assert.equal(plan.pins.scope, scope)
    }
    if (offline) {
      assert.equal(plan.structural, true)
      assert.equal(plan.narrow, focus?.objective)
      if (narrow) assert.deepEqual(plan.pins.exactParent, exactParent)
      assert.equal(plan.families, (!narrow && families) || undefined)
      assert.equal(plan.exact, (!narrow && exact) || undefined)
      if (exact) assert.deepEqual(plan.pins.familyParent, familyParent)
      if (followup) {
        assert.deepEqual(plan.pins.branchParent, branchParent)
        assert.equal(plan.pins.interval, followup.digest)
      }
      assert.equal(plan.symbolic, !narrow && symbolic ? 2 : undefined)
      if (symbolic) assert.equal(plan.pins.structuralLedger, structuralLedger)
      if (branches) assert.deepEqual(plan.pins.symbolicParent, symbolicParent)
      if (narrow) assert.equal(plan.experiments, undefined)
      else
        assert.deepEqual(plan.experiments, {
          ...structuralPolicy!.experiments,
          ...(plan.experiments?.policy ? { policy: 'adaptive-v1' } : {}),
        })
      assert.equal(plan.pins.survey, hash(offline))
      assert.deepEqual(plan.pins.previous, previous)
    }
    assert.deepEqual(plan.cases, cases)
    assert.deepEqual(plan.excludedThreads, excludedThreads)
    assert.equal(plan.pins.names, hash(names))
    assert.equal(plan.pins.controls, hash(controls))
    assert.deepEqual(plan.pins.sealed, sealed)
    assert.deepEqual(read(join(dir, 'events.json')), db.events(key))
    assert.equal(plan.key, key)
    assert.deepEqual(plan.limits, limits)
    assert.deepEqual(plan.total, total)
    const data = await audit(
      db,
      plan,
      replay ? verify : undefined,
      names,
      interrupted ? 'interrupted' : 'closed',
    )
    if (command === 'finish-review') {
      assert.equal(key, branchKey)
      assert.equal(hash(plan), branchParent.manifest)
      assert.equal(data.ledger, branchParent.ledger)
      assert.equal(hash(data), branchParent.replay)
      const { digest, extra, calls } = reviewedBranches()
      return { digest, extra, calls }
    }
    if (command === 'evaluate') {
      assert(!branches && symbolic && offline)
      const record = evaluateArchive(db.events(key), offline.survey)
      const digest = hash(record)
      retain(join(folder, 'evaluation-' + digest + '.json'), record)
      return { digest, ...record }
    }
    if (command === 'derive') {
      assert(key === structuralKey && data.ledger === structuralLedger)
      const records = db
        .events(key)
        .flatMap((r) => (r.kind === 'decision' && r.detail.experiment ? [r.detail.experiment] : []))
      return verifyOffline(plan.cases[0].target, fromShapes(records), verify, folder, data.ledger)
    }
    if (replay)
      retain(
        join(dir, (interrupted ? 'interrupted-replay-' : 'replay-') + hash(data) + '.json'),
        data,
      )
    const review =
      !families && branches && replay
        ? reviewBranches(
            db
              .events(key)
              .flatMap((r) =>
                r.kind === 'decision' && r.detail.experiment ? [r.detail.experiment] : [],
              ),
          )
        : undefined
    if (review) retain(join(dir, 'review-' + hash(data) + '.json'), { ledger: data.ledger, review })
    return {
      review,
      interruption: data.interruption,
      ledger: data.ledger,
      checks: data.receipts.length,
      receipt: hash(data),
      calls: 0,
    }
  }
  if (command === 'certificates') {
    assert(offline)
    const batch = certificateQueries(cases[0].target, offline)
    const start = Date.now()
    const checks = []
    const workers = new Set<string>()
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    for (const [q, fresh] of [
      [batch.positive, false],
      [batch.positive, true],
      [batch.negative, true],
    ] as const) {
      const v = await verify(q, fresh)
      const evidence = { survey: hash(offline), q, fresh, v }
      const receipt = hash(evidence)
      retain(join(folder, 'modular-' + receipt + '.json'), evidence)
      assert.equal(v.source, sha(q.code))
      assert(v.worker && !workers.has(v.worker))
      workers.add(v.worker)
      assert.equal(v.ok, q === batch.positive, v.log.slice(0, 1000))
      if (!v.ok) assert(v.log.includes('unsolved goals'))
      checks.push(receipt)
    }
    return {
      scope: 'modular implications only',
      count: batch.count,
      checks,
      calls: 0,
      elapsedMs: Date.now() - start,
    }
  }
  const runtime = version()
  const plan: Plan = {
    ...protocol,
    ...(structuralPolicy ??
      (follow
        ? {
            experiments: {
              requests: 6,
              work: 200_000_000,
              opening: {
                target: '7565719bbd37a1817b610327d3ff82e8a72851391b17fa78c9468399091f331f',
                request: {
                  kind: 'search' as const,
                  limit: '1000000000000000000',
                  steps: 165_000_000,
                },
              },
            },
          }
        : {})),
    key,
    cases,
    excludedThreads,
    limits,
    total,
    pins: { ...origin, runtime, sealed, controls: hash(controls), names: hash(names) },
  }
  if (plan.experiments) plan.experiments.policy = 'adaptive-v1'
  const path = join(folder, hash(plan) + '.json')
  assert(!db.events(key).length && !existsSync(dir), 'Already opened')
  if (command === 'rehearse') {
    clean()
    const controlsReport = regression(db, names)
    assert.equal(controlsReport.failures, 12)
    assert.equal(controlsReport.acceptedControls, 10)
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    const targets = []
    for (const { target: t } of cases) {
      console.error('Controls', t.id)
      targets.push(await preflight(t, 'adaptive', t.goal.includes('Type*')))
    }
    const checks = []
    for (const { check: q, data: v } of controls) {
      console.error('Replay', q.id, q.kind)
      const r = await verify(q, true)
      assert(r.source === v.source && r.ok === v.ok && r.worker !== v.worker)
      assert.equal(replayLog(r.log), replayLog(v.log))
      checks.push(r)
    }
    clean()
    assert.deepEqual(runtime, version())
    const evidence = { plan, targets, checks, controlsReport, ...(offline ? { offline } : {}) }
    const digest = hash(evidence)
    retain(join(folder, digest + '.json'), evidence)
    retain(path, { scope: hash(plan) })
    return {
      scope: hash(plan),
      seal: digest,
      limits,
      total,
      targets: targets.length,
      checks: checks.length,
      calls: 0,
    }
  }
  assert(command === 'start' && seal && /^[0-9a-f]{64}$/.test(seal))
  const evidence = read(join(folder, seal + '.json'))
  assert(
    hash(evidence) === seal &&
      read(path).scope === hash(plan) &&
      hash(evidence.plan) === hash(plan),
  )
  assert(evidence.targets.length === cases.length && evidence.checks.length === controls.length)
  async function admit() {
    clean()
    assertPinned()
    assert.deepEqual(version(), runtime)
    if (narrow) assert.equal(db.events(exactKey).at(-1)?.digest, exactParent.ledger)
    if (exact) assert.equal(db.events(familyKey).at(-1)?.digest, familyParent.ledger)
    if (families) assert.equal(db.events(branchKey).at(-1)?.digest, branchParent.ledger)
    if (branches) assert.equal(db.events(symbolicKey).at(-1)?.digest, symbolicParent.ledger)
    if (symbolic) assert.equal(db.events(structuralKey).at(-1)?.digest, structuralLedger)
    if (structural) assert.equal(db.events(continuationKey).at(-1)?.digest, previous.ledger)
    if (follow) assert.equal(db.events(recoveryKey).at(-1)?.digest, parent.ledger)
    assert(!process.env.CI && (await signedIn()), 'ChatGPT authentication required')
  }
  await admit()
  mkdirSync(dir, { mode: 0o700 })
  retain(join(dir, 'manifest.json'), plan)
  try {
    const result = await conduct(db, plan, {
      ask,
      check: verify,
      names,
      admit,
      stopping: () => existsSync(drain),
    })
    await audit(db, plan, undefined, names)
    return result
  } finally {
    retain(join(dir, 'events.json'), db.events(key))
  }
}
try {
  assert(
    !extra.length &&
      (command === 'start' || (follow && !structural && command === 'rehearse')
        ? !!argument
        : !argument),
  )
  console.log(
    JSON.stringify(
      command === 'status'
        ? report(db, key)
        : command === 'stop'
          ? stop()
          : command === 'regression'
            ? regression(db, inventoryNames())
            : await runner(db).run(key, run),
      null,
      2,
    ),
  )
} finally {
  db.close()
}
