import assert from 'node:assert/strict'
import { mkdirSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { submissionIssue } from '../proofs.ts'
import { byId } from '../official.ts'
import { packageAccepted } from '../evaluation.ts'
import { type Lemma, symbolFor, proveHelper, closure, inspectHelper } from '../lemmas.ts'
import { helperWorker } from '../mathlib.ts'
import { type BudgetLedger } from '../forecast/ledger.ts'
import { normalizedDiagnostic } from '../forecast/policy.ts'
import { check, generate, fresh, leanFailure } from './official.ts'
import { category } from './decide.ts'
import { key, inspectTransfer, type Bridge, limits } from './transfer.ts'
import { read, retain, root, verifyStored } from './store.ts'
import { hash, environment } from './manifest.ts'

export type Result = ReturnType<typeof inspectTransfer>
export const dir = join(root, key)
const receipt = join(root, 'receipts', key + '.json')
export const verify: Bridge['verify'] = async (job, deps, ms, p) => {
  const code = generate(p.target, job, deps)
  if (job.role === 'replay' || job.role === 'delete') return fresh(p.target.id, code, ms)
  if (job.role === 'consumer') return check(job, p.target, deps, ms)
  let worker = ''
  const result = await proveHelper(
    byId(p.target.id)!,
    { proof: job.proof, statement: job.statement, dependencies: [] },
    [],
    ms,
    (name) => (worker = name),
  )
  if (
    !result.ok &&
    /heartbeat|timeout|failed to load|failed to import|out of memory|unknown module|stack overflow|internal error|sorryAx|depends on axioms/i.test(
      result.log,
    )
  )
    throw Error('Helper integrity failure')
  return { code, worker, ok: result.ok, log: result.log, receipt: result.ok ? result.lemma : null }
}
function receiptFor(db: BudgetLedger, r: Result) {
  const p = r.packet
  assert.equal(verifyStored(db).digest, p.parent)
  assert.equal(
    p.screen,
    hash(read(join(root, 'first', 'gates-' + p.screen.slice(0, 12) + '.json'))),
  )
  if (r.calls) {
    const control = r.probe?.receipt as {
      identity: string
      worker: string
      incompleteWorker: string
      receipt: { sha256: string }
    }
    assert(r.probe?.ok && control.worker !== control.incompleteWorker)
    assert.equal(control.identity, sha(p.identity))
    assert.equal(control.receipt.sha256, control.identity)
  }
  for (const c of r.checks) {
    const deps = c.dependencies.length ? [r.checks[0]] : []
    assert.equal(generate(p.target, c, deps), c.code)
    if (c.role === 'helper' && c.ok) {
      const l = c.receipt as Lemma
      assert.equal(l.receipt.sha256, c.sourceHash)
      closure(byId(p.target.id)!, [l], [l.id])
    }
    if (c.key === 'goal') {
      if (c.ok) packageAccepted(p.target.id, c.code, c.receipt)
      else assert(leanFailure(c.log))
    }
  }
  return {
    ledger: r.digest,
    parent: p.parent,
    manifest: hash(p),
    report: hash(r),
    events: hash(db.events(key)),
    sources: r.checks.map((c) => c.sourceHash),
  }
}
export function archive(db: BudgetLedger, r: Result) {
  assert(r.ended !== null)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  retain(join(dir, 'report.json'), r)
  retain(join(dir, 'events.json'), db.events(key))
  for (const c of r.checks) retain(join(dir, c.role + '.lean'), c.code)
  retain(receipt, receiptFor(db, r))
}
export function auditTransfer(db: BudgetLedger) {
  const r = inspectTransfer(db)
  assert(r.ended !== null)
  assert.deepEqual(read(join(dir, 'report.json')), r)
  assert.deepEqual(read(join(dir, 'events.json')), db.events(key))
  for (const c of r.checks)
    assert.equal(sha(readFileSync(join(dir, c.role + '.lean'), 'utf8')), c.sourceHash)
  assert.deepEqual(read(receipt), receiptFor(db, r))
  return r
}

// Recheck only the exact archived sources, in fresh isolated workers without
// dispatching writers. A later replay never upgrades the in-budget decision.
export async function replayTransfer(db: BudgetLedger) {
  const r = auditTransfer(db)
  const p = r.packet
  if (!r.checks.length)
    return { status: 'no_checked_source', calls: 0, ledger: r.digest, matches: [] }
  assert.equal(p.environment.image, environment().image)
  const workers = new Set(r.checks.map((c) => c.worker))
  const matches = []
  for (const c of r.checks.filter((c) => c.role !== 'replay')) {
    let worker, ok, log
    if (c.role === 'helper') {
      const raw = await helperWorker(p.target.module, c.code, 120000)
      worker = raw.worker
      const v = inspectHelper(c.code, symbolFor(p.helper), raw.code, raw.out)
      ok = v.ok
      log = v.log
    } else {
      const v = await fresh(p.target.id, c.code, 180000)
      worker = v.worker
      ok = v.ok
      log = v.log
    }
    assert(!workers.has(worker) && ok === c.ok)
    workers.add(worker)
    if (!ok) assert.equal(category(log), category(c.log))
    matches.push({
      role: c.role,
      source: c.sourceHash,
      worker,
      ok,
      logHash: sha(log),
      normalizedMatch: normalizedDiagnostic(log) === normalizedDiagnostic(c.log),
    })
  }
  return { status: 'replayed', calls: 0, ledger: r.digest, matches }
}
export function formatFailure(r: Result) {
  const answer = r.answers.at(-1)
  if (answer?.error !== 'format') return null
  const issue = submissionIssue.safeParse(answer.issue)
  return {
    role: answer.slot === 1 ? 'helper' : 'consumer',
    reason: issue.success
      ? issue.data
      : answer.issue === 'self_reference'
        ? 'self_reference'
        : 'unclassified',
  }
}
export function summary(db: BudgetLedger) {
  if (!db.events(key).length) return null
  const r = existsSync(receipt) ? auditTransfer(db) : inspectTransfer(db)
  const audited = existsSync(receipt)
  return {
    id: key,
    target: r.packet.target.id,
    helper: r.packet.helper,
    status: r.status,
    formatFailure: formatFailure(r),
    audited,
    credit: audited && r.credit,
    verified: audited && r.verified,
    started: r.started,
    ended: r.ended,
    calls: r.calls,
    tokens: r.tokens,
    pending: r.pending,
    limits,
    checks: r.checks.map((c) => ({
      role: c.role,
      ok: c.ok,
      source: c.sourceHash,
      diagnostic: c.ok ? '' : c.log.slice(0, 800),
    })),
  }
}
