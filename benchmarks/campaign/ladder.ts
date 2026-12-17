import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { versions, sha, assertPinned } from '../../verifier/official/pins.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { reviewInterrupted } from './ladder-review.ts'
import { byId } from '../../server/official.ts'
import { inspectOfficial } from '../../server/mathlib.ts'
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
const argv = process.argv.slice(2)
const routed = argv[0] === 'solo-first'
const adaptive = routed || argv[0] === 'erdos358'
const single = adaptive || argv[0] === 'ramsey'
if (single) argv.shift()
const key = routed ? soloFirst.key : adaptive ? erdos.key : single ? ramsey.key : prior
const total = routed ? soloFirst.total : adaptive ? erdos.total : single ? ramsey.total : priorTotal
const limits = adaptive ? extensionLimits : fixedLimits
const mode = adaptive ? 'extended' : undefined
const dir = join(root, key),
  receipt = join(root, 'receipts', key + '.json')
const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
const preview = (digest: string) => join(root, 'previews', key + '-' + digest + '.json')
function unused() {
  assert(!db.events(key).length && !existsSync(receipt) && !existsSync(dir), 'Already bound')
}
function build() {
  assertPinned()
  const previous = single
    ? { rows: db.events(prior), receipt: read(join(root, 'receipts', prior + '.json')) }
    : undefined
  const { targets: ts, history } = targets(key, previous)
  const config = policy([
    ...(routed
      ? [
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
  return {
    ...(routed
      ? { study: soloFirst.key, feedback: 'solo-first' as const, index: hash(inventoryNames()) }
      : adaptive
        ? { study: erdos.key, feedback: 'diagnostic-v3' as const }
        : single
          ? { study: ramsey.key, feedback: 'diagnostic-v2' as const }
          : { feedback: 'diagnostic-v2' as const }),
    targets: ts,
    history,
    ...config,
    limits,
    total,
    versions,
  }
}
function independent(q: Query, workerMode: 'diagnostic' | 'extended' | undefined = mode): Checked {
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
        ['benchmarks/campaign/ladder-worker.ts', ...(workerMode ? [workerMode] : [])],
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
  return { synthetic: true, reduction, example, dep, deletions }
}
async function rehearse() {
  unused()
  const b = build(),
    checks = []
  for (const t of b.targets) {
    checks.push(await preflight(t, mode))
    console.error('Passed statement and controls', t.id)
  }
  const path = await exercise(b.targets[0])
  const evidence = { calls: 0, checks, path }
  assert.deepEqual(build(), b)
  const plan = { ...b, controls: hash(evidence) },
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
  }
}
function live(p: Plan) {
  const sessions = new Map<string, ReturnType<typeof writerProcess>>()
  const io: IO = {
    async write(session, prompt, reset) {
      try {
        assert.deepEqual(environment(), p.environment)
        assert.equal(reset, !sessions.has(session))
        if (reset) {
          const child = writerProcess('xhigh', 'tactics')
          sessions.set(session, child)
          await child.open()
        }
        const {
          response,
          cumulative: _,
          ...meta
        } = await sessions.get(session)!.ask(prompt, 900000)
        const parsed: ReturnType<typeof submission> = adaptive
          ? submission(response)
          : researchSubmission(response)
        if (!parsed.ok)
          return {
            ...meta,
            issue: parsed.reason,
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
          ? { fault: err.issue ?? 'provider', usage: err.usage ?? undefined }
          : { fault: 'writer' }
      }
    },
    async check(q, fresh) {
      retain(join(dir, 'sources', sha(q.code) + '.lean'), q.code)
      return fresh ? independent(q) : runCheck(q, mode)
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
  if (single) assert.equal((await replayLedger(db, prior)).status, 'halted')
  if (routed) {
    const last = await replayLedger(db, erdos.key)
    assert(
      last.status === 'complete' &&
        last.ledger === read(join(root, 'receipts', erdos.key + '.json')).ledger,
    )
  }
  if (adaptive) {
    const previous = await replayLedger(db, ramsey.key)
    assert(
      previous.status === 'halted' &&
        previous.ledger === read(join(root, 'receipts', ramsey.key + '.json')).ledger,
    )
    assert(
      evidence.path.deletions.length === 2 && evidence.path.deletions.every((v: Checked) => !v.ok),
    )
  }
  assert.deepEqual(plan, { ...build(), controls: hash(evidence) })
  assert(
    evidence.calls === 0 &&
      evidence.path.synthetic &&
      evidence.path.dep.used &&
      evidence.checks.length === plan.targets.length,
  )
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
  const ev = db.events(key)
  const workers = new Set(
    ev.flatMap((e) =>
      e.kind === 'decision' && e.detail.data ? [(e.detail.data as Checked).worker] : [],
    ),
  )
  const results = []
  for (const e of ev) {
    if (e.kind !== 'decision' || !e.detail.check || !e.detail.data) continue
    const q = e.detail.check as Query,
      old = e.detail.data as Checked
    const code = readFileSync(join(dir, 'sources', old.source + '.lean'), 'utf8')
    assert.equal(code, q.code)
    const v = independent({ ...q, code })
    assert(
      !workers.has(v.worker) &&
        v.source === old.source &&
        v.ok === old.ok &&
        v.used === old.used &&
        replayLog(v.log) === replayLog(old.log),
    )
    workers.add(v.worker)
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
  if (cmd !== 'start') assert(!args.length)
  const result =
    cmd === 'status'
      ? progress(db, key)
      : cmd === 'audit'
        ? await audit()
        : await runner(db).run(key, async () => {
            if (routed && cmd === 'index') return buildIndex()
            if (routed && cmd === 'benchmark') return benchmark(db, inventoryNames(), independent)
            if (cmd === 'rehearse') return rehearse()
            if (cmd === 'start') return start(args)
            if (cmd === 'replay') return replay()
            if (cmd === 'comparison' && adaptive) {
              await audit()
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
            throw Error('Expected status, rehearse, start, audit, replay, allocation or review')
          })
  console.log(JSON.stringify(result, null, 2))
} finally {
  db.close()
}
