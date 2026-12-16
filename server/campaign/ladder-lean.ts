import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { byId } from '../official.ts'
import { officialWorker, helperWorker } from '../mathlib.ts'
import { inspectHelper } from '../lemmas.ts'
import { workerBudget } from './erdos358.ts'
import { rejectionFeedback } from './ladder-recovery.ts'
import { name, originalType, importLine, direct, type Target } from './assembly.ts'

export type Query = { id: string; kind: 'full' | 'helper' | 'term'; code: string }
export type Checked = {
  ok: boolean
  source: string
  worker: string
  log: string
  used?: boolean
  receipt?: unknown
  probe?: { worker: string; digest: string }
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
export async function runCheck(q: Query, mode?: 'diagnostic' | 'extended'): Promise<Checked> {
  if (mode === 'diagnostic') assert(q.kind === 'helper')
  const start = Date.now()
  const time = () =>
    mode === 'extended' ? workerBudget(Date.now() - start) : mode === 'diagnostic' ? 360000 : 180000
  const t = byId(q.id)
  assert(
    t?.official && !t.official.reference && q.code.startsWith('import ' + t.official.module + '\n'),
  )
  const source = sha(q.code)
  if (q.kind === 'full') {
    const r = await officialWorker(t, q.code, time())
    if (!r.ok) {
      const why = await rejectionFeedback(r.log, () =>
        helperWorker(t.official!.module, q.code + '#print axioms OMA.solution\n', time()),
      )
      if (why.probe) assert.notEqual(r.worker, why.probe.worker)
      return { source, worker: r.worker, ok: false, ...why }
    }
    assert(r.receipt?.sha256 === source)
    // Successful checker output includes a random audit nonce. Keep the verified axiom line.
    const log = r.log.match(/^'OMA\.solution' [^\n]+/m)![0]
    return { source, worker: r.worker, ok: r.ok, log, receipt: r.receipt }
  }
  const decl = q.code.match(/#print axioms ([\w.]+)\n$/)?.[1]
  assert(decl)
  const raw = await helperWorker(t.official.module, q.code, time())
  const result = inspectHelper(q.code, decl, raw.code, raw.out)
  if (
    !result.ok &&
    /out of memory|failed to load|failed to import|stack overflow|internal error|killed/i.test(
      result.log,
    )
  )
    throw Error('Helper infrastructure failure')
  const v = { source, worker: raw.worker, ok: result.ok, log: result.log }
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

export async function preflight(t: Target, mode?: 'extended') {
  const identity = query(
    t,
    importLine(t) +
      'theorem psIdentity : (' +
      t.goal +
      ') = (' +
      originalType(t) +
      ') := by rfl\n#print axioms psIdentity\n',
    'helper',
  )
  const a = await runCheck(identity, mode)
  assert(a.ok, a.log)
  const blank = await runCheck(query(t, direct(t, 'skip')), mode)
  assert(!blank.ok && blank.log.includes('unsolved goals'))
  const simple = await runCheck(query(t, direct(t, 'first | rfl | simp | omega')), mode)
  assert(!simple.ok, 'Routine automation solved the target')
  return { id: t.id, identity: a, blank, simple }
}
