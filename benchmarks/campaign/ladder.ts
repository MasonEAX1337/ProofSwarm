import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { versions, sha, assertPinned } from '../../verifier/official/pins.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { reviewInterrupted } from './ladder-review.ts'
import { byId } from '../../server/official.ts'
import { inspectOfficial, officialMemoryReceipt } from '../../server/mathlib.ts'
import { signedIn } from '../../server/adapters.ts'
import { runner } from '../../server/campaign/service.ts'
import { environment, hash } from '../../server/campaign/manifest.ts'
import { policy } from '../../server/campaign/capability-lean.ts'
import { retain, read, root } from '../../server/campaign/store.ts'
import {
  key as prior,
  limits as fixedLimits,
  total as priorTotal,
  ladder,
  progress,
  replayLedger,
  type Plan,
  type IO,
} from '../../server/campaign/ladder.ts'
import { benchmark, buildIndex, inventoryNames } from './solo-first.ts'
import { soloFirst } from '../../server/campaign/solo-first.ts'
import { specialist, redirected, qualifyGap } from '../../server/campaign/late-handoff.ts'
import {
  benchmarkExploration,
  benchmarkCounterexamples,
  counterexampleControls,
} from './counterexamples.ts'
import { selection } from '../../server/campaign/selection.ts'
import {
  freshTarget,
  definitionControl,
  validateSelectionControls,
} from '../../server/campaign/selection-target.ts'
import {
  construction,
  constructionUse,
  upperBound,
  qualifyUpperBound,
} from '../../server/campaign/graph-construction.ts'
import { qualifyPair } from '../../server/campaign/paired-gaps.ts'
import { localFork } from './offline-assembly.ts'
import { reviewPartial } from './partial-review.ts'
import { partialParent, rehearsePartial } from './partial-upper.ts'
import { hindman, support as hindmanSupport } from '../../server/campaign/hindman.ts'
import { hindmanParent } from './hindman.ts'
import { pivot } from '../../server/campaign/pivot.ts'
import { pivotTargets, pivotControls, validatePivot } from './pivot.ts'
import { partialUpper, partialSubmission } from '../../server/campaign/partial-upper.ts'
import { constructionParent, upperBoundParent } from './graph-construction.ts'
import { reviewPairs } from './paired-gaps.ts'
import { screenArchive } from './selection.ts'
import { counting, countingSupport } from '../../server/campaign/prime-counting.ts'
import { parent, guidedParent, countingParent, benchmarkHandoff } from './specialist.ts'
import { erdos, submission } from '../../server/campaign/erdos358.ts'
import {
  shadowAllocation,
  compareCheckpoint,
  extensionLimits,
} from '../../server/campaign/call-allocation.ts'
import { replayLog } from '../../server/campaign/ladder-recovery.ts'
import { ramsey, targets } from '../../server/campaign/ladder-targets.ts'
import {
  preflight,
  runCheck,
  query,
  term,
  type Query,
  type Checked,
  type Mode,
} from '../../server/campaign/ladder-lean.ts'
import {
  assemble,
  splitPlan,
  conditional,
  helper,
  type Target,
} from '../../server/campaign/assembly.ts'
import { writerProcess, SessionFault } from '../minif2f/threads.ts'
import { researchSubmission } from '../../server/proofs.ts'

process.umask(0o077)
import { study, summary, completion, balance } from '../../server/campaign/final-evaluation.ts'
import { finalTargets, checkedParent, checkedBalance, balanceSummary } from './final-evaluation.ts'
const argv = process.argv.slice(2)
const unspent = argv[0] === 'final-balance'
const finishing = unspent || argv[0] === 'final-completion'
const finalPanel = finishing || argv[0] === 'final-evaluation'
const evaluation = unspent ? balance : finishing ? completion : study
const recovering = argv[0] === 'hindman'
const guided = argv[0] === 'redirected'
const focused = argv[0] === 'prime-counting'
const building = argv[0] === 'graph-construction'
const pivotStudy = argv[0] === 'pivot'
const partialStudy = argv[0] === 'partial-upper'
const bounding = partialStudy || argv[0] === 'upper-bound'
const paired = building || bounding
const pairParent = partialStudy ? partialParent : bounding ? upperBoundParent : constructionParent
const carried = recovering || paired || focused || guided || argv[0] === 'specialist'
const recovery = recovering
  ? hindman
  : partialStudy
    ? partialUpper
    : bounding
      ? upperBound
      : building
        ? construction
        : focused
          ? counting
          : guided
            ? redirected
            : specialist
const selecting = argv[0] === 'selection'
const routed = finalPanel || selecting || argv[0] === 'solo-first'
const adaptive = pivotStudy || carried || routed || argv[0] === 'erdos358'
const single = adaptive || argv[0] === 'ramsey'
if (single) argv.shift()
const key = finalPanel
  ? evaluation.key
  : pivotStudy
    ? pivot.key
    : selecting
      ? selection.key
      : carried
        ? recovery.key
        : routed
          ? soloFirst.key
          : adaptive
            ? erdos.key
            : single
              ? ramsey.key
              : prior
const total = finalPanel
  ? evaluation.total
  : pivotStudy
    ? pivot.total
    : selecting
      ? selection.limits
      : carried
        ? recovery.limits
        : routed
          ? soloFirst.total
          : adaptive
            ? erdos.total
            : single
              ? ramsey.total
              : priorTotal
const limits = pivotStudy
  ? pivot.limits
  : selecting
    ? selection.limits
    : carried
      ? recovery.limits
      : adaptive
        ? extensionLimits
        : fixedLimits
const mode = pivotStudy || carried || routed ? 'adaptive' : adaptive ? 'extended' : undefined
const dir = join(root, key),
  receipt = join(root, 'receipts', key + '.json')
if (carried && argv[0] === 'counterexample-controls')
  mkdirSync('.data/forecast', { recursive: true, mode: 0o700 })
const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
const preview = (digest: string) => join(root, 'previews', key + '-' + digest + '.json')
function unused() {
  assert(!db.events(key).length && !existsSync(receipt) && !existsSync(dir), 'Already bound')
}
function earlierThreads() {
  const ids = new Set<string>()
  const rows = db.db.prepare('SELECT DISTINCT campaign FROM events WHERE campaign<>?').all(key)
  for (const r of rows)
    for (const e of db.events(String(r.campaign))) {
      if (e.kind !== 'settle') continue
      for (const c of e.charges) {
        const thread = (c.evidence?.answer as { thread?: string } | undefined)?.thread
        if (thread) ids.add(sha(thread))
      }
    }
  assert(ids.size > 0)
  return [...ids].sort()
}
async function build(archive?: string) {
  assertPinned()
  const config = policy([
    ...(unspent ? ['docs/final-balance.md'] : []),
    ...(finishing ? ['docs/final-completion.md'] : []),
    ...(finalPanel
      ? [
          'benchmarks/campaign/final-evaluation.ts',
          'server/campaign/final-evaluation.ts',
          'docs/final-evaluation.md',
          'server/forecast/targets.ts',
          'verifier/official/pins.ts',
        ]
      : []),
    ...(recovering
      ? [
          'server/campaign/hindman.ts',
          'benchmarks/campaign/hindman.ts',
          'server/campaign/pivot.ts',
          'server/campaign/paired-gaps.ts',
          'docs/hindman.md',
        ]
      : []),
    ...(pivotStudy
      ? [
          'benchmarks/campaign/pivot.ts',
          'server/campaign/pivot.ts',
          'server/campaign/descent.ts',
          'server/campaign/paired-gaps.ts',
          'server/forecast/targets.ts',
          'docs/pivot.md',
        ]
      : []),
    ...(partialStudy
      ? ['benchmarks/campaign/partial-upper.ts', 'server/campaign/partial-upper.ts']
      : []),
    ...(paired
      ? [
          'benchmarks/campaign/graph-construction.ts',
          'server/campaign/graph-construction.ts',
          'server/campaign/paired-gaps.ts',
        ]
      : []),
    ...(carried ? ['benchmarks/campaign/specialist.ts', 'docs/specialist.md'] : []),
    ...(selecting || paired
      ? [
          'benchmarks/campaign/selection.ts',
          'server/campaign/selection.ts',
          'server/campaign/selection-target.ts',
          'server/forecast/targets.ts',
          'docs/gap-selection.md',
        ]
      : []),
    'server/campaign/late-handoff.ts',
    'server/campaign/prime-counting.ts',
    ...(routed || carried
      ? [
          'benchmarks/campaign/counterexample.lean',
          'benchmarks/campaign/arithmetic-slice.lean',
          'server/campaign/exploration.ts',
          'server/campaign/strategy.ts',
          'server/campaign/counterexample-search.ts',
          'server/campaign/counterexamples.ts',
          'docs/counterexamples.md',
          'benchmarks/campaign/solo-first.ts',
          'benchmarks/campaign/repair-names.lean',
          'server/campaign/solo-first.ts',
          'docs/solo-first.md',
        ]
      : []),
    'server/campaign/assembly.ts',
    'server/campaign/erdos358.ts',
    'server/campaign/call-allocation.ts',
    'server/campaign/ladder.ts',
    'server/campaign/ladder-recovery.ts',
    'server/campaign/ladder-lean.ts',
    'server/campaign/ladder-targets.ts',
    'server/campaign/official.ts',
    'server/campaign/comparison.ts',
    'server/campaign/manifest.ts',
    'server/official.ts',
    'server/adapters.ts',
    'benchmarks/campaign/ladder.ts',
    'benchmarks/campaign/ladder-worker.ts',
    'docs/left-to-solve-ladder.md',
  ])
  const common = { ...config, limits, total, versions }
  if (finalPanel) {
    const parent = finishing
      ? await (unspent ? checkedBalance : checkedParent)(db, inventoryNames())
      : null
    if (parent) {
      const prior = parent.plan
      assert.deepEqual(
        { ...prior.environment, revision: common.environment.revision },
        common.environment,
      )
      assert.equal(prior.index, hash(inventoryNames()))
      assert.deepEqual(prior.versions, versions)
    }
    return {
      ...common,
      ...finalTargets(
        parent ? { targets: parent.plan.targets, rows: parent.rows } : undefined,
        unspent,
      ),
      ...(unspent
        ? {
            carry: balance.debit,
            limited: balance.limited,
            limitedCaps: balance.limitedCaps,
            omit: balance.finished,
          }
        : {}),
      study: evaluation.key,
      feedback: 'counterexamples-v2' as const,
      index: hash(inventoryNames()),
      excludedThreads: earlierThreads(),
    }
  }
  if (pivotStudy)
    return {
      ...common,
      ...pivotTargets(),
      study: pivot.key,
      feedback: 'pivot-v1' as const,
      excludedThreads: earlierThreads(),
    }
  if (selecting) {
    const screen = await screenArchive(db, undefined, archive)
    return {
      ...common,
      ...freshTarget(),
      study: selection.key,
      feedback: 'selection-v1' as const,
      index: hash(inventoryNames()),
      excludedThreads: earlierThreads(),
      screen,
    }
  }
  if (recovering)
    return {
      ...common,
      ...(await hindmanParent(db, config.environment.image)),
      excludedThreads: earlierThreads(),
    }
  if (paired)
    return {
      ...common,
      ...(await pairParent(db, config.environment.image)),
      excludedThreads: earlierThreads(),
    }
  if (focused) return { ...(await countingParent(db, config.environment.image)), ...common }
  if (guided) return { ...(await guidedParent(db, config.environment.image)), ...common }
  if (carried)
    return {
      ...(await parent(db, config.environment.image)).plan,
      feedback: 'counterexamples-v2' as const,
      ...common,
    }
  const previous = single
    ? { rows: db.events(prior), receipt: read(join(root, 'receipts', prior + '.json')) }
    : undefined
  const { targets: ts, history } = targets(key, previous)
  return {
    ...(routed
      ? {
          study: soloFirst.key,
          feedback: 'counterexamples-v2' as const,
          index: hash(inventoryNames()),
        }
      : adaptive
        ? { study: erdos.key, feedback: 'diagnostic-v3' as const }
        : single
          ? { study: ramsey.key, feedback: 'diagnostic-v2' as const }
          : { feedback: 'diagnostic-v2' as const }),
    targets: ts,
    history,
    ...common,
  }
}
function independent(q: Query, workerMode: Mode | undefined = mode, bounded = false): Checked {
  const home = mkdtempSync(join(tmpdir(), 'proofswarm-lts-'))
  try {
    const host = execFileSync(
      'docker',
      ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'],
      { encoding: 'utf8' },
    ).trim()
    assert(host.startsWith('unix://'))
    return JSON.parse(
      execFileSync(
        process.execPath,
        [
          'benchmarks/campaign/ladder-worker.ts',
          ...(workerMode ? [workerMode] : []),
          ...(bounded ? ['bounded'] : []),
        ],
        {
          input: JSON.stringify(q),
          encoding: 'utf8',
          maxBuffer: 2 ** 22,
          timeout: 400000,
          env: {
            PATH: process.env.PATH,
            HOME: home,
            CODEX_HOME: join(home, 'codex'),
            DOCKER_HOST: host,
          },
        },
      ),
    )
  } finally {
    rmSync(home, { force: true, recursive: true })
  }
}
async function exercise(t: Target) {
  // Synthetic theorem in the same imported module. No candidate solution for a panel target.
  const synthetic = { ...t, goal: '(1 : ℕ) = 1 ∧ (2 : ℕ) = 2', decl: 'psFixture' }
  const split = splitPlan(synthetic, 'exact ⟨psFact1, psFact2⟩', ['(1 : ℕ) = 1', '(2 : ℕ) = 2'])!
  const combined = assemble(synthetic, split, ['rfl', 'rfl'])
  const fixture = (s: string) => s.replace('type_of% @psFixture', synthetic.goal)
  const code = fixture(combined.code)
  const reduction = await runCheck(query(t, fixture(conditional(synthetic, split)), 'helper'), mode)
  const example = await runCheck(query(t, helper(synthetic, split, 0, 'rfl'), 'helper'), mode)
  const dep = independent(term(t, code, 2))
  assert(reduction.ok && example.ok && dep.ok && dep.used)
  const deletions = []
  for (const [i, d] of combined.without.entries()) {
    const v = await runCheck(query(t, fixture(d) + '#print axioms OMA.solution\n', 'helper'), mode)
    assert(!v.ok && v.log.includes('Unknown identifier `psFact' + (i + 1) + '`'), v.log)
    deletions.push(v)
  }
  if (selecting) {
    const definitions = independent(query(t, definitionControl(t.module), 'helper'))
    assert(definitions.ok, definitions.log)
    return { synthetic: true, reduction, example, dep, deletions, definitions }
  }
  return { synthetic: true, reduction, example, dep, deletions }
}
function sealPlan(base: Awaited<ReturnType<typeof build>>, evidence: { path: object }) {
  const path = evidence.path
  if ('study' in base && base.study === pivot.key) {
    const { reductions } = path as Awaited<ReturnType<typeof pivotControls>>['path']
    return { ...base, structures: reductions.map((r) => r.split), controls: hash(evidence) }
  }
  if ('study' in base && (base.study === counting.key || base.study === hindman.key)) {
    assert('supportDigest' in path && typeof path.supportDigest === 'string')
    assert.match(path.supportDigest, /^[a-f0-9]{64}$/)
    return { ...base, supportDigest: path.supportDigest, controls: hash(evidence) }
  }
  return { ...base, controls: hash(evidence) }
}

async function rehearse(archive?: string) {
  unused()
  const b = await build(archive)
  const evidence = pivotStudy
    ? await pivotControls(b.targets, async (q) => {
        const v = independent(q)
        console.error(q.id, q.kind, v.ok ? 'accepted' : 'rejected')
        return v
      })
    : await standardControls(b)
  if (pivotStudy)
    await validatePivot(b.targets, evidence as Awaited<ReturnType<typeof pivotControls>>)
  assert.deepEqual(await build(archive), b)
  const plan = sealPlan(b, evidence),
    manifest = hash(plan)
  mkdirSync(join(root, 'previews'), { recursive: true, mode: 0o700 })
  retain(preview(manifest), { plan, evidence })
  return {
    key,
    manifest,
    calls: 0,
    targets: b.targets.map((t) => t.id),
    limits,
    total,
    environment: b.environment,
    ...('reductions' in evidence.path
      ? {
          reductions: evidence.path.reductions.map((r) => ({
            id: r.id,
            decision: r.decision,
            premises: r.split.facts.length,
            checks: r.results.length,
          })),
        }
      : {}),
    ...('handoff' in b
      ? {
          source: b.handoff.source,
          statement: sha(b.handoff.split.facts[building ? construction.index : 0]),
        }
      : {}),
  }
}
async function standardControls(b: Awaited<ReturnType<typeof build>>) {
  const checks = []
  for (const t of b.targets) {
    checks.push(await preflight(t, mode, finalPanel && t.goal.includes('Type*')))
    console.error('Passed statement and controls', t.id)
  }
  const path =
    'handoff' in b
      ? await gate(
          b.targets[0],
          b.handoff,
          undefined,
          'countingParent' in b ? b.countingParent : undefined,
          'savedConstruction' in b ? b.savedConstruction : undefined,
        )
      : await exercise(b.targets[0])
  return { calls: 0, checks, path, ...(unspent ? { memory: memoryControl() } : {}) }
}
function memoryControl(saved?: Checked) {
  const row = db.events(completion.key).at(-2)
  assert(row?.kind === 'decision' && row.run === balance.limited && row.detail.fault)
  const q = row.detail.check as Query
  const v = saved ?? independent(q, 'adaptive', true)
  const m = v.memory
  assert(v.source === sha(q.code) && !v.ok && !v.receipt && m?.name === v.worker && m)
  assert(officialMemoryReceipt(v.worker, m.events, m.start, m.end, q.id, m.status, m.verdict))
  return v
}
async function gate(
  t: Target,
  h: NonNullable<Plan['handoff']>,
  recorded?: Checked[],
  original?: Plan['countingParent'],
  saved?: Plan['savedConstruction'],
) {
  const checks: Checked[] = []
  const verify = async (q: Query) => {
    const v = recorded ? recorded[checks.length] : independent(q)
    assert(v?.worker && v.source === sha(q.code) && !checks.some((x) => x.worker === v.worker))
    checks.push(v)
    return v
  }
  if (bounding) {
    assert(saved && (await qualifyUpperBound(t, h.split, saved, verify)))
    assert((await verify(query(t, definitionControl(t.module), 'helper'))).ok)
    // Exercise the same assembly and both deletions on a separate synthetic goal.
    const fake = { ...t, decl: 'psFixture' }
    const fixture = splitPlan(fake, 'exact ⟨psFact1,psFact2⟩', ['(1 : ℕ) = 1', '(2 : ℕ) = 2'])!
    const built = assemble(fake, fixture, ['rfl', 'rfl'])
    const replace = (s: string) => s.replace('type_of% @psFixture', fixture.facts.join(' ∧ '))
    const dep = await verify(term(t, replace(built.code), 2))
    assert(dep.ok && dep.used)
    for (const [i, code] of built.without.entries()) {
      const cut = await verify(query(t, replace(code) + '#print axioms OMA.solution\n', 'helper'))
      assert(!cut.ok && cut.log.includes('Unknown identifier `psFact' + (i + 1) + '`'))
    }
    if (partialStudy) await rehearsePartial(t, h.split, verify)
    return { source: h.source, checks }
  }
  if (building) {
    assert(await qualifyPair(t, h.split, verify))
    assert((await verify(query(t, definitionControl(t.module), 'helper'))).ok)
    // Rehearse the success path without a proof of either research task.
    const fake = { ...t, decl: 'psFixture' }
    const fixture = splitPlan(fake, 'exact ⟨psFact1,psFact2⟩', ['(1 : ℕ) = 1', '(2 : ℕ) = 2'])!
    const { use, deletion } = constructionUse(fake, fixture, 'rfl')
    const exercise = (q: Query) =>
      verify({ ...q, code: q.code.replace('type_of% @psFixture', fixture.facts.join(' ∧ ')) })
    const dep = await exercise(use)
    const cut = await exercise(deletion)
    assert(dep.ok && dep.used && !cut.ok && cut.log.includes('Unknown identifier `psFact2`'))
    return { source: h.source, checks }
  }
  assert((await qualifyGap(t, h.split, verify)) && checks.length === 4)
  if (recovering) {
    const packet = await hindmanSupport(t, verify)
    assert(packet)
    return { source: h.source, checks, supportDigest: sha(packet) }
  }
  if (original) {
    const packet = await countingSupport(t, original, h.split, verify)
    assert(packet)
    assert.equal(checks.length, 7)
    return { source: h.source, checks, supportDigest: sha(packet) }
  }
  return { source: h.source, checks }
}
function live(p: Plan) {
  const sessions = new Map<string, ReturnType<typeof writerProcess>>()
  const io: IO = {
    async write(session, prompt, reset, deadline) {
      try {
        assert.deepEqual(environment(), p.environment)
        if (finalPanel) assert(await signedIn(), 'ChatGPT session changed')
        assert.equal(reset, !sessions.has(session))
        if (reset) {
          const child = writerProcess('xhigh', partialStudy ? 'partial' : 'tactics')
          sessions.set(session, child)
          await child.open()
        }
        const { response, cumulative, ...identity } = await sessions
          .get(session)!
          .ask(
            prompt,
            deadline !== undefined
              ? Math.max(1, deadline - Date.now())
              : pivotStudy
                ? pivot.writerSeconds * 1000
                : carried || selecting
                  ? specialist.writerSeconds * 1000
                  : 900000,
          )
        const meta = finishing ? { ...identity, cumulative } : identity
        const parsed: ReturnType<typeof partialSubmission> = partialStudy
          ? partialSubmission(response)
          : adaptive
            ? submission(response)
            : researchSubmission(response)
        if (!parsed.ok && parsed.reason === 'abstained')
          return { ...meta, abstained: true as const }
        if (!parsed.ok)
          return {
            ...meta,
            issue: parsed.reason,
            ...(parsed.trigger ? { trigger: parsed.trigger } : {}),
            ...(parsed.line ? { line: parsed.line } : {}),
            ...(parsed.restriction ? { restriction: parsed.restriction } : {}),
          }
        const facts =
          session.endsWith('/planner') && (reset || routed) && parsed.notes.trim()
            ? parsed.notes
                .trim()
                .split(/\r?\n/)
                .map((x) => x.trim())
            : []
        return {
          ...meta,
          ...(parsed.normalized ? { normalized: parsed.normalized } : {}),
          proof: parsed.tactic,
          ...(facts.length ? { facts } : {}),
        }
      } catch (err) {
        return err instanceof SessionFault
          ? {
              fault: err.issue ?? (finishing ? err.message : 'provider'),
              usage: err.usage ?? undefined,
            }
          : { fault: 'writer' }
      }
    },
    async check(q, fresh) {
      retain(join(dir, 'sources', sha(q.code) + '.lean'), q.code)
      return fresh ? independent(q) : runCheck(q, mode, unspent)
    },
    close() {
      for (const s of sessions.values()) s.close()
      sessions.clear()
    },
  }
  return io
}
function files() {
  return readdirSync(join(dir, 'sources'))
    .sort()
    .map((f) => [f, sha(readFileSync(join(dir, 'sources', f)))])
}
async function audit() {
  const r = await replayLedger(db, key, routed ? inventoryNames() : undefined)
  const e = db.events(key)
  assert.deepEqual(r, progress(db, key))
  assert.deepEqual(read(join(dir, 'events.json')), e)
  assert.deepEqual(read(join(dir, 'report.json')), JSON.parse(JSON.stringify(r)))
  assert.deepEqual(read(receipt), { manifest: r.manifest, ledger: r.ledger, files: files() })
  const frozen = read(preview(String(r.manifest)))
  assert.equal(hash(frozen.plan), r.manifest)
  assert.equal(hash(frozen.evidence), frozen.plan.controls)
  if (finishing) {
    const parent = await (unspent ? checkedBalance : checkedParent)(db, inventoryNames())
    assert.deepEqual(frozen.plan.targets, parent.plan.targets.slice(unspent ? 8 : 4))
    assert.deepEqual(frozen.plan.total, evaluation.total)
    assert.deepEqual(frozen.plan.limits, completion.limits)
  }
  if (pivotStudy) {
    assert.deepEqual(frozen.plan.limits, pivot.limits)
    assert.deepEqual(frozen.plan.total, pivot.total)
    await validatePivot(frozen.plan.targets, frozen.evidence)
    const { reductions } = frozen.evidence.path as Awaited<ReturnType<typeof pivotControls>>['path']
    assert.deepEqual(
      frozen.plan.structures,
      reductions.map((r) => r.split),
    )
  }
  if (selecting) {
    const p = frozen.plan
    assert.deepEqual(p.limits, selection.limits)
    assert.deepEqual(p.total, selection.limits)
    assert.deepEqual(p.screen, await screenArchive(db, undefined, p.screen.digest))
    validateSelectionControls(p.targets[0], frozen.evidence)
  }
  if (carried) {
    const parentPlan = recovering
      ? await hindmanParent(db, frozen.plan.environment.image)
      : paired
        ? await pairParent(db, frozen.plan.environment.image)
        : focused
          ? await countingParent(db, frozen.plan.environment.image)
          : guided
            ? await guidedParent(db, frozen.plan.environment.image)
            : (await parent(db, frozen.plan.environment.image)).plan
    const feedback = frozen.plan.feedback
    assert(
      paired || recovering
        ? feedback === parentPlan.feedback
        : (!guided && feedback === 'counterexamples-v2') ||
            feedback === 'counterexamples-v1' ||
            feedback === parentPlan.feedback,
    )
    for (const [field, value] of Object.entries({ ...parentPlan, feedback }))
      assert.deepEqual(frozen.plan[field], value)
    assert.deepEqual(frozen.plan.limits, recovery.limits)
    assert.deepEqual(frozen.plan.total, recovery.limits)
    const path = frozen.evidence.path
    assert(Array.isArray(path.checks))
    assert.deepEqual(
      path,
      await gate(
        parentPlan.targets[0],
        parentPlan.handoff,
        path.checks,
        frozen.plan.countingParent,
        frozen.plan.savedConstruction,
      ),
    )
    if (focused || recovering) assert.equal(frozen.plan.supportDigest, path.supportDigest)
  }
  for (const row of e)
    if (row.kind === 'decision' && row.detail.check) {
      const q = row.detail.check as Query
      const saved = row.detail.data as Checked | undefined
      if (q.kind === 'full' && saved?.ok) {
        const receipt = saved.receipt as { verdict: unknown }
        const result = inspectOfficial(byId(q.id)!, q.code, 0, receipt.verdict)
        assert(result.ok)
        assert.deepEqual(result.receipt, receipt)
      }
      assert.equal(readFileSync(join(dir, 'sources', sha(q.code) + '.lean'), 'utf8'), q.code)
    }
  return r
}
async function start(args: string[]) {
  const [digest] = args
  assert.deepEqual(args, [digest, '--live', '--accept-reported-metering'])
  assert.match(digest, /^[0-9a-f]{64}$/)
  unused()
  assert(!process.env.CI && (await signedIn()), 'ChatGPT authentication required')
  const { plan, evidence } = read(preview(digest))
  assert.equal(hash(plan), digest)
  if (single && !pivotStudy && !carried && !selecting)
    assert.equal((await replayLedger(db, prior)).status, 'halted')
  if (routed && !selecting) {
    const last = await replayLedger(db, erdos.key)
    assert(
      last.status === 'complete' &&
        last.ledger === read(join(root, 'receipts', erdos.key + '.json')).ledger,
    )
  }
  if (adaptive && !pivotStudy && !carried && !selecting) {
    const previous = await replayLedger(db, ramsey.key)
    assert(
      previous.status === 'halted' &&
        previous.ledger === read(join(root, 'receipts', ramsey.key + '.json')).ledger,
    )
    assert(
      evidence.path.deletions.length === 2 && evidence.path.deletions.every((v: Checked) => !v.ok),
    )
  }
  if (selecting) validateSelectionControls(plan.targets[0], evidence)
  assert.deepEqual(
    plan,
    sealPlan(await build(selecting ? plan.screen.digest : undefined), evidence),
  )
  assert(evidence.calls === 0 && evidence.checks.length === plan.targets.length)
  if (unspent) {
    assert(evidence.memory)
    memoryControl(evidence.memory)
  }
  if (carried) {
    assert('handoff' in plan)
    assert(Array.isArray(evidence.path.checks))
    assert.deepEqual(
      evidence.path,
      await gate(
        plan.targets[0],
        plan.handoff,
        evidence.path.checks,
        'countingParent' in plan ? plan.countingParent : undefined,
        'savedConstruction' in plan ? plan.savedConstruction : undefined,
      ),
    )
    if (focused || recovering)
      assert('supportDigest' in plan && plan.supportDigest === evidence.path.supportDigest)
  } else if (pivotStudy) await validatePivot(plan.targets, evidence)
  else assert(evidence.path.synthetic && evidence.path.dep.used)
  for (const [i, v] of evidence.checks.entries())
    assert(v.id === plan.targets[i].id && v.identity.ok && !v.blank.ok && !v.simple.ok)
  mkdirSync(join(dir, 'sources'), { recursive: true, mode: 0o700 })
  const r = await ladder(db, plan, live(plan), routed ? inventoryNames() : undefined)
  retain(join(dir, 'events.json'), db.events(key))
  retain(join(dir, 'report.json'), r)
  retain(receipt, { manifest: digest, ledger: r.ledger, files: files() })
  return audit()
}
async function replay() {
  const r = await audit()
  assertPinned()
  const p = read(preview(String(r.manifest))).plan
  assert.equal(p.environment.image, environment().image)
  const enhanced =
    p.feedback === 'hindman-v1' ||
    p.feedback === 'pivot-v1' ||
    p.feedback === 'partial-upper-v1' ||
    p.feedback === 'upper-bound-v1' ||
    p.feedback === 'construction-v1' ||
    p.feedback === 'selection-v1' ||
    p.feedback === 'adaptive-v2' ||
    p.feedback === 'counterexamples-v1' ||
    p.feedback === 'counterexamples-v2'
  const ev = db.events(key)
  const workers = new Set(
    ev.flatMap((e) =>
      e.kind === 'decision' && e.detail.data
        ? [(e.detail.data as Checked).worker, (e.detail.data as Checked).probe?.worker]
        : [],
    ),
  )
  const results = []
  for (const e of ev) {
    if (e.kind !== 'decision' || !e.detail.check || !e.detail.data) continue
    const q = e.detail.check as Query,
      old = e.detail.data as Checked
    const code = readFileSync(join(dir, 'sources', old.source + '.lean'), 'utf8')
    assert.equal(code, q.code)
    const v = independent(
      { ...q, code },
      enhanced ? 'adaptive' : adaptive ? 'extended' : undefined,
      unspent && !!old.memory,
    )
    assert.equal(!!v.memory, !!old.memory)
    assert(
      !workers.has(v.worker) &&
        v.source === old.source &&
        v.ok === old.ok &&
        v.used === old.used &&
        replayLog(v.log) === replayLog(old.log),
    )
    workers.add(v.worker)
    if (enhanced) {
      assert.equal(v.errors, old.errors)
      assert.deepEqual(v.branches, old.branches)
      assert.deepEqual(v.probe?.sites, old.probe?.sites)
      assert.equal(v.probe?.feedback, old.probe?.feedback)
      assert.equal(v.feedback, old.feedback)
      if (v.probe) {
        assert(!workers.has(v.probe.worker))
        workers.add(v.probe.worker)
      }
    }
    results.push(v)
  }
  const data = { ledger: r.ledger, results, calls: 0 }
  retain(join(root, 'checks', key + '-replay-' + hash(data) + '.json'), data)
  return {
    key,
    status: r.status,
    ledger: r.ledger,
    replay: hash(data),
    checked: results.length,
    calls: 0,
  }
}
try {
  const [cmd, ...args] = argv
  const reviewing = partialStudy && (cmd === 'review' || cmd === 'verify-local')
  if (finalPanel)
    assert(['status', 'rehearse', 'start', 'audit', 'replay', 'comparison'].includes(cmd))
  if ((recovering || pivotStudy || focused || paired) && !reviewing)
    assert(['status', 'rehearse', 'start', 'audit', 'replay'].includes(cmd))
  if (guided) assert(['status', 'rehearse', 'start', 'audit', 'replay', 'explore'].includes(cmd))
  if (selecting)
    assert(['benchmark', 'rehearse', 'start', 'status', 'audit', 'replay', 'pairs'].includes(cmd))
  if (reviewing || (selecting && (cmd === 'rehearse' || cmd === 'pairs')))
    assert(args.length === 1 && /^[0-9a-f]{64}$/.test(args[0]))
  else if (guided && cmd === 'explore') assert(args.length <= 1)
  else if (cmd !== 'start') assert(!args.length)
  const result =
    cmd === 'status'
      ? progress(db, key)
      : cmd === 'audit'
        ? await audit()
        : await runner(db).run(key, async () => {
            if (reviewing) {
              const report = await audit()
              assert(
                report.status === 'futility' &&
                  report.calls === 1 &&
                  report.settled === 1 &&
                  report.tokens !== null,
              )
              if (cmd === 'verify-local') {
                assert(typeof report.ledger === 'string' && typeof report.manifest === 'string')
                return localFork(args[0], report.ledger, report.manifest, independent)
              }
              return reviewPartial(db, args[0], independent)
            }
            if (guided && cmd === 'explore') {
              assertPinned()
              const r = await audit()
              assert(
                r.status === 'futility' && r.calls === 1 && r.settled === 1 && r.tokens !== null,
              )
              return benchmarkExploration(db, environment().image, independent, args[0])
            }
            if (carried && !guided && cmd === 'counterexample-controls') {
              assertPinned()
              return counterexampleControls(independent)
            }
            if (carried && !guided && cmd === 'counterexamples') {
              assertPinned()
              const r = await audit()
              assert(
                r.status === 'futility' && r.calls === 2 && r.settled === 2 && r.tokens !== null,
              )
              return benchmarkCounterexamples(db, environment().image, independent)
            }
            if (carried && !guided && cmd === 'benchmark') {
              assertPinned()
              return benchmarkHandoff(db, environment().image, independent)
            }
            if (selecting && cmd === 'pairs') {
              const report = await audit()
              assert(
                report.status === 'futility' &&
                  report.tokens !== null &&
                  report.settled === report.calls,
              )
              return reviewPairs(db, args[0], independent)
            }
            if (selecting && cmd === 'benchmark') return screenArchive(db, independent)
            if (routed && cmd === 'index') return buildIndex()
            if (routed && cmd === 'benchmark') return benchmark(db, inventoryNames(), independent)
            if (cmd === 'rehearse') return rehearse(args[0])
            if (cmd === 'start') return start(args)
            if (cmd === 'replay') return replay()
            if (cmd === 'comparison' && adaptive && !carried) {
              const r = await audit()
              if (unspent) return balanceSummary(db)
              if (finalPanel)
                return summary(r, db.events(key), read(preview(String(r.manifest))).plan.targets)
              return compareCheckpoint(db.events(key))
            }
            if (cmd === 'allocation' && !adaptive) {
              await audit()
              return shadowAllocation(db.events(key))
            }
            if (cmd === 'review') {
              await audit()
              return reviewInterrupted(db.events(key), independent)
            }
            throw Error('Unknown ladder command. See the study protocol for valid commands.')
          })
  console.log(JSON.stringify(result, null, 2))
} finally {
  db.close()
}
