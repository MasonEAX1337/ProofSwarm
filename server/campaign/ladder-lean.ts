import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { byId } from '../official.ts'
import {
  officialWorker,
  helperWorker,
  OfficialMemoryLimit,
  WorkerMemoryLimit,
  VerifiedDeadline,
  type DeadlineEvidence,
  type MemoryEvidence,
} from '../mathlib.ts'
import { inspectHelper } from '../lemmas.ts'
import { snapshots, type Branch } from './counterexamples.ts'
import { signatureSource, parseSignatures } from './prime-counting.ts'
import { workerBudget } from './erdos358.ts'
import { rejectionFeedback, locatedDiagnostics, type Diagnostic } from './ladder-recovery.ts'
import { name, originalType, importLine, direct, type Target } from './assembly.ts'

export type Query = {
  id: string
  kind: 'full' | 'helper' | 'term' | 'snapshot' | 'signatures'
  code: string
  countErrors?: true
}
export type Checked = Diagnostic & {
  ok: boolean
  source: string
  worker: string
  errors?: number | null
  feedback?: string
  branches?: Branch[]
  used?: boolean
  receipt?: unknown
  memory?: MemoryEvidence
  deadline?: DeadlineEvidence
}
export function query(t: Target, code: string, kind: Query['kind'] = 'full'): Query {
  return { id: t.id, code, kind }
}
export function term(t: Target, code: string, count: number, partialIndex?: number) {
  const declaration = partialIndex === undefined ? 'OMA.solution' : 'psConditional'
  assert(count === 1 || count === 2)
  if (partialIndex !== undefined) assert(count === 1 && (partialIndex === 0 || partialIndex === 1))
  const tail =
    '\nrun_cmd do\n  let some (.thmInfo info) := (← Lean.getEnv).find? `' +
    declaration +
    ' | throwError "missing solution"\n  if ' +
    Array.from(
      { length: count },
      (_, i) => 'info.value.getUsedConstants.contains `' + name(partialIndex ?? i),
    ).join(' && ') +
    ' then\n    Lean.logInfo "all dependencies present"\n  else\n    Lean.logInfo "dependency absent"\n#print axioms ' +
    declaration +
    '\n'
  assert(code.startsWith(importLine(t)))
  return query(
    t,
    code.replace(importLine(t), importLine(t).trimEnd() + '\nimport Lean\n\n') + tail,
    'term',
  )
}
export type Mode = 'diagnostic' | 'extended' | 'adaptive'
// Opt-in only for initial attempts. Confirmation, dependency, deletion and
// identity controls always use runCheck and fail closed.
export async function initialCheck(q: Query): Promise<Checked> {
  try {
    return await runCheck(q, 'adaptive', true)
  } catch (e) {
    if (!(e instanceof VerifiedDeadline) || !['helper', 'full'].includes(q.kind)) throw e
    return {
      ok: false,
      source: sha(q.code),
      worker: e.evidence.name,
      deadline: e.evidence,
      log: 'Lean reached the six-minute verification deadline. No proof verdict is available.',
    }
  }
}
export async function runCheck(q: Query, mode?: Mode, bounded = false): Promise<Checked> {
  if (mode === 'diagnostic') assert(q.kind === 'helper')
  const start = Date.now()
  const time = () =>
    mode === 'extended' || mode === 'adaptive'
      ? workerBudget(Date.now() - start)
      : mode === 'diagnostic'
        ? 360000
        : 180000
  const t = byId(q.id)
  assert(
    t?.official && !t.official.reference && q.code.startsWith('import ' + t.official.module + '\n'),
  )
  const source = sha(q.code)
  if (q.kind === 'full') {
    let r
    try {
      r = await officialWorker(t, q.code, time(), bounded)
    } catch (err) {
      if (!bounded || !(err instanceof OfficialMemoryLimit)) throw err
      return {
        source,
        worker: err.evidence.name,
        ok: false,
        memory: err.evidence,
        log: 'Submission exceeded the isolated 4 GiB memory limit. No proof verdict is available.',
      }
    }
    if (!r.ok) {
      const why = await rejectionFeedback(
        r.log,
        () =>
          helperWorker(
            t.official!.module,
            mode === 'adaptive' ? q.code : q.code + '#print axioms OMA.solution\n',
            time(),
          ),
        mode === 'adaptive',
      )
      if (why.probe) assert.notEqual(r.worker, why.probe.worker)
      return { source, worker: r.worker, ok: false, ...why }
    }
    assert(r.receipt?.sha256 === source)
    // Successful checker output includes a random audit nonce. Keep the verified axiom line.
    const log = r.log.match(/^'OMA\.solution' [^\n]+/m)![0]
    return { source, worker: r.worker, ok: r.ok, log, receipt: r.receipt }
  }
  if (q.kind === 'signatures') {
    assert(mode === 'adaptive' && q.code === signatureSource(t.official.module))
    const raw = await helperWorker(t.official.module, q.code, time())
    return { source, worker: raw.worker, ok: true, log: parseSignatures(raw.code, raw.out) }
  }
  if (q.kind === 'snapshot') {
    assert(mode === 'adaptive')
    const raw = await helperWorker(t.official.module, q.code, time())
    locatedDiagnostics(raw.out)
    const branches = snapshots(q.code, raw.code, raw.out)
    return {
      source,
      worker: raw.worker,
      ok: false,
      log: 'Arithmetic branches ' + sha(JSON.stringify(branches)),
      branches,
    }
  }
  const decl = q.code.match(/#print axioms ([\w.]+)\n$/)?.[1]
  assert(decl)
  // Unlike the official wrapper, the helper execs Lean directly. The worker
  // emits WorkerMemoryLimit only for a matching daemon OOM and exit 137.
  const observe = bounded && mode === 'adaptive' && q.kind === 'helper'
  let raw
  try {
    raw = await helperWorker(t.official.module, q.code, time(), observe)
  } catch (err) {
    if (!observe || !(err instanceof WorkerMemoryLimit)) throw err
    return {
      source,
      worker: err.receipt.name,
      ok: false,
      memory: { ...err.receipt, start, end: Date.now(), status: 137, verdict: null },
      log: 'Helper exceeded the isolated 4 GiB memory limit. No proof verdict is available.',
    }
  }
  const result = inspectHelper(q.code, decl, raw.code, raw.out)
  if (
    !result.ok &&
    /out of memory|failed to load|failed to import|stack overflow|internal error|killed/i.test(
      result.log,
    )
  )
    throw Error('Helper infrastructure failure')
  const v = { source, worker: raw.worker, ok: result.ok, log: result.log }
  if (mode === 'adaptive' && !result.ok && raw.code === 1 && q.kind === 'helper') {
    const { sites, feedback } = locatedDiagnostics(raw.out)
    if (q.countErrors) {
      const exhausted = /maximum number of heartbeats|timeout|maximum recursion depth/i.test(
        raw.out,
      )
      return { ...v, feedback, errors: exhausted ? null : sites.length }
    }
    return { ...v, feedback }
  }
  if (q.kind !== 'term') return v
  assert(result.ok)
  const line = q.code.split('\n').findIndex((x) => x === 'run_cmd do') + 1
  const reports = raw.out
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x))
    .filter((x) => x.severity === 'information' && x.pos.line === line && x.pos.column === 0)
  assert(
    reports.length === 1 &&
      ['all dependencies present', 'dependency absent'].includes(reports[0].data),
  )
  return { ...v, used: reports[0].data === 'all dependencies present' }
}

// In the two polymorphic panel statements, separate occurrences of Type*
// create independent levels. Bind one arbitrary universe on both sides.
export function identityQuery(t: Target, sharedUniverse = false) {
  if (sharedUniverse) assert.equal(t.goal.split('Type*').length, 2)
  return query(
    t,
    importLine(t) +
      'theorem psIdentity' +
      (sharedUniverse ? '.{u}' : '') +
      ' : (' +
      (sharedUniverse ? t.goal.replace('Type*', 'Type u') : t.goal) +
      ') = (' +
      originalType(t) +
      (sharedUniverse ? '.{u}' : '') +
      ') := by rfl\n#print axioms psIdentity\n',
    'helper',
  )
}
export async function preflight(t: Target, mode?: 'extended' | 'adaptive', sharedUniverse = false) {
  const a = await runCheck(identityQuery(t, sharedUniverse), mode)
  assert(a.ok, a.log)
  const blank = await runCheck(query(t, direct(t, 'skip')), mode)
  assert(!blank.ok && blank.log.includes('unsolved goals'))
  const simple = await runCheck(query(t, direct(t, 'first | rfl | simp | omega')), mode)
  assert(!simple.ok, 'Routine automation solved the target')
  return { id: t.id, identity: a, blank, simple }
}
