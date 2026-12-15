import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import type { BudgetLedger } from '../forecast/ledger.ts'
import { audit, outcome } from './audit.ts'
import { id, hash, validate, type Manifest } from './manifest.ts'
import { reconstruct, terminal, type Report } from './controller.ts'

export const root = '.data/campaigns'
export const folder = join(root, id)
export const manifestPath = (digest: string) => join(root, 'previews', digest + '.json')
export function retain(path: string, value: unknown) {
  const data = typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n'
  if (existsSync(path))
    assert.equal(sha(readFileSync(path, 'utf8')), sha(data), 'Local evidence changed')
  else writeFileSync(path, data, { mode: 0o600, flag: 'wx' })
}
export function savePreview(plan: Manifest, pool?: unknown) {
  validate(plan)
  mkdirSync(join(root, 'previews'), { recursive: true, mode: 0o700 })
  if (pool) {
    assert.equal(hash(pool), plan.inventoryHash)
    retain(join(root, 'previews', plan.inventoryHash + '.pool.json'), pool)
  }
  const path = manifestPath(plan.digest)
  retain(path, plan)
  return path
}
export const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
export const readPool = (digest: string) => {
  assert.match(digest, /^[a-f0-9]{64}$/)
  return read(join(root, 'previews', digest + '.pool.json'))
}
export function saved(digest: string): Manifest {
  assert.match(digest, /^[a-f0-9]{64}$/)
  const plan = read(manifestPath(digest))
  validate(plan)
  assert.equal(plan.digest, digest)
  assert.equal(hash(readPool(plan.inventoryHash)), plan.inventoryHash)
  return plan
}

// A public projection contains no raw provider response, private journals or host paths.
export function view(r: Report, ledger: BudgetLedger) {
  const events = ledger.events(id)
  const outstanding = r.pending ? events.findLast((e) => e.kind === 'reserve')?.request : undefined
  const complete = events
    .filter((e) => e.kind === 'decision' && e.detail.answer)
    .map((e) => (e.kind === 'decision' ? (e.detail.answer as { slot: number }).slot : 0))
  const ready = terminal(r.status) && existsSync(join(root, 'receipts', id + '.json'))
  const wallMs = (r.ended ?? Date.now()) - r.started
  const roles: Record<string, { calls: number; tokens: number | null }> = {}
  for (const a of r.attempts) {
    const x = (roles[a.role] ??= { calls: 0, tokens: 0 })
    x.calls++
    x.tokens = x.tokens === null || a.tokens === null ? null : x.tokens + a.tokens
  }
  return {
    sequence: events.length,
    digest: r.digest,
    status: r.status,
    reason: r.reason,
    requested: r.requested,
    plan: r.plan,
    target: r.target,
    started: r.started,
    deadline: r.started + r.plan.caps.seconds * 1000,
    ended: r.ended,
    remaining: r.remaining,
    wallMs,
    workerMs: [...r.probes, ...r.attempts, ...r.checks].reduce(
      (x, y) => x + y.ended - y.started,
      0,
    ),
    roles,
    probes: r.probes.map(({ id, reason, graph, eligible }) => ({ id, reason, graph, eligible })),
    audited: ready,
    calls: r.calls,
    tokens: r.tokens,
    pending: r.pending,
    knownTokens: r.attempts.reduce((sum, a) => sum + (a.tokens ?? 0), 0),
    outstanding: (outstanding?.context.tasks ?? []) as {
      key: string
      slot: number
      role: string
      wave: number
      agent: string
    }[],
    complete,
    decisions: r.decisions,
    attempts: r.attempts.map(
      ({
        wave,
        slot,
        role,
        key,
        agent,
        parents,
        issue,
        error,
        tokens,
        dependencies,
        started,
        ended,
        promptHash,
      }) => ({
        wave,
        slot,
        role,
        key,
        agent,
        parents,
        issue,
        error,
        tokens,
        dependencies,
        started,
        ended,
        promptHash,
      }),
    ),
    checks: r.checks.map(({ role, slot, key, ok, sourceHash, dependencies, code, log }) => ({
      role,
      slot,
      key,
      ok,
      sourceHash,
      dependencies,
      code,
      diagnostic: ok
        ? ''
        : log
            .replace(/OMA_AUDIT_[a-f0-9]{32}[\s\S]*/g, '')
            .trim()
            .slice(0, 1800),
    })),
    outcome: outcome(r),
  }
}
export type View = ReturnType<typeof view>
function receipt(r: Report, ledger: BudgetLedger) {
  const final = r.checks.at(-1)
  return {
    id,
    version: 1,
    manifest: r.plan.digest,
    ledger: r.digest,
    report: hash(r),
    events: hash(ledger.events(id)),
    source: final?.sourceHash ?? null,
    verdicts: hash(r.checks.map((c) => c.receipt)),
    classification: r.status,
  }
}
export function sealResult(ledger: BudgetLedger, r: Report) {
  if (!terminal(r.status)) return
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  mkdirSync(join(root, 'receipts'), { recursive: true, mode: 0o700 })
  retain(join(folder, 'report.json'), r)
  retain(join(folder, 'events.json'), ledger.events(id))
  if (r.checks.length) retain(join(folder, 'last.lean'), r.checks.at(-1)!.code)
  audit(ledger, r)
  retain(join(root, 'receipts', id + '.json'), receipt(r, ledger))
}
export function verifyStored(ledger: BudgetLedger) {
  const r = audit(ledger, read(join(folder, 'report.json')))
  assert.deepEqual(read(join(folder, 'events.json')), ledger.events(id))
  assert.deepEqual(saved(r.plan.digest), r.plan)
  assert.deepEqual(read(join(root, 'receipts', id + '.json')), receipt(r, ledger))
  if (r.checks.length)
    assert.equal(sha(readFileSync(join(folder, 'last.lean'), 'utf8')), r.checks.at(-1)!.sourceHash)
  return r
}
export function inspect(ledger: BudgetLedger) {
  if (!ledger.events(id).length) return null
  const r = reconstruct(ledger)
  if (terminal(r.status) && existsSync(join(root, 'receipts', id + '.json'))) verifyStored(ledger)
  return view(r, ledger)
}
