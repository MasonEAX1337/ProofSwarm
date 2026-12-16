import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { read, root } from './store.ts'
import { BudgetLedger } from '../forecast/ledger.ts'
import { proofBody } from '../proofs.ts'
import { contestWorker, contestWorkerHash } from '../mathlib.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { type Task, hash } from '../../benchmarks/minif2f/panel.ts'
import { errorSites, type ErrorSite } from '../../benchmarks/minif2f/diagnostic-localization.ts'
import { boundedInspection } from '../../benchmarks/minif2f/verify.ts'
import { meter } from '../../benchmarks/minif2f/threads.ts'
import { experiment } from '../../benchmarks/minif2f/escalation.ts'
import { selection, check } from './capability-lean.ts'
import { render } from './capability.ts'

type Fault = ErrorSite & { message: string }
const reason = /^`(dsimp|simp|simp_all|ring_nf)` made no progress$/
export function edits(proof: string, faults: Fault[]) {
  const lines = proofBody(proof).split('\n')
  if (!faults.length) return []
  const changes = new Map<number, string>()
  for (const { line, column, last, message } of faults) {
    const tactic = reason.exec(message)?.[1]
    if (!tactic || line !== last || !lines[line] || column < 0) return []
    const parts = Array.from(lines[line])
    const before = parts.slice(0, column).join('')
    const after = parts.slice(column).join('')
    if (
      !new RegExp('^' + tactic + '(?: |$)').test(after) ||
      !/^(?: *| *· +| *all_goals +| *<;> +)$/.test(before)
    )
      return []
    changes.set(line, before + 'try ' + after)
  }
  return [lines.map((x, i) => changes.get(i) ?? x).join('\n')]
}

// A local tactic can expose several implicit equality obligations. Never
// assume they are reflexive. Ask Lean to check the complete modified source.
export function finish(proof: string, diagnostic: string) {
  const m = /^Line (\d+), column \d+: unsolved goals\n/.exec(diagnostic)
  const goals = diagnostic.split('\n').filter((x) => x.startsWith('⊢ '))
  if (
    !m ||
    /\nLine \d+, column/.test(diagnostic) ||
    !goals.length ||
    goals.some((g) => !g.includes(' = '))
  )
    return []
  const lines = proofBody(proof).split('\n')
  const n = Number(m[1]) - 1
  const header = /^( *)have\b.*:= by *$/.exec(lines[n] ?? '')
  if (!header) return []
  const pad = lines[n + 1]?.match(/^ +/)?.[0]
  if (!pad || pad.length <= header[1].length) return []
  let at = n + 1
  while (at < lines.length && (!lines[at].trim() || lines[at].startsWith(pad))) at++
  lines.splice(at, 0, pad + 'all_goals rfl')
  return [lines.join('\n')]
}

// The only proof inputs are rejected, hash-checked sources from the already
// audited development ledger. No new prompt, account access or file override.
export function parents() {
  const { target, history } = selection()
  const db = new BudgetLedger('.data/phase5/comparison/ledger.sqlite')
  try {
    const rows = db.events(experiment.campaign)
    const v = rows.flatMap((row) => {
      if (row.kind !== 'settle' || row.run !== target.statementHash) return []
      return row.charges.map((c) => {
        const e = c.evidence!
        const turn = e.turn as { usage: unknown; effort: string }
        const usage = meter.parse(turn.usage)
        assert.equal(c.tokens, usage.totalTokens)
        const checks = e.checks as { source: string; log: string; ok: boolean; target: string }[]
        assert.equal(checks.length, 1)
        const [rejected] = checks
        const proof = proofBody(String(e.proof))
        assert(!rejected.ok && rejected.target === target.statementHash)
        assert.equal(sha(render(target, proof)), rejected.source)
        return { proof, source: rejected.source, log: rejected.log, effort: turn.effort, usage }
      })
    })
    assert.equal(v.length, 4)
    return { history, target, prior: v }
  } finally {
    db.close()
  }
}

async function located(t: Task, proof: string) {
  const code = render(t, proof)
  const raw = await contestWorker(code, 180000)
  const v = boundedInspection(code, raw)
  const faults: Fault[] = []
  if (!v.ok) {
    const sites = errorSites(code, proof, v.log, raw.out)
    const errors = raw.out
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x))
      .filter((x) => x.severity === 'error')
    for (const [i, s] of sites.entries()) faults.push({ ...s, message: errors[i].data })
  }
  return { worker: raw.worker, source: sha(code), ok: v.ok, log: v.log, faults }
}

export async function recover() {
  const { history, target, prior } = parents()
  const start = Date.now()
  const attempts = []
  const workers = new Set<string>()
  let winner = null
  for (const p of prior) {
    if (!p.log.split('\n').every((x) => reason.test(x))) continue
    const parent = await located(target, p.proof)
    assert(!parent.ok && p.source === parent.source && parent.log === p.log)
    assert(!workers.has(parent.worker))
    workers.add(parent.worker)
    const proposals = edits(p.proof, parent.faults)
    const trials = []
    for (const proof of proposals) {
      const code = render(target, proof)
      const v = await check(code)
      assert(!workers.has(v.worker) && v.source !== parent.source)
      workers.add(v.worker)
      trials.push(v)
      if (!v.ok) {
        if (trials.length === 1) proposals.push(...finish(proof, v.diagnostic ?? ''))
        continue
      }
      const replay = await check(code)
      assert(
        replay.ok &&
          replay.source === v.source &&
          replay.log === v.log &&
          !workers.has(replay.worker),
      )
      winner = { code, parent: parent.source, source: v.source, replay }
      break
    }
    attempts.push({ parent, trials })
    if (winner) break
  }
  return {
    history,
    target: target.statementHash,
    id: target.id,
    pins: versions,
    checker: contestWorkerHash,
    prior: prior.map(({ source, usage, effort }) => ({ source, usage, effort })),
    attempts,
    winner,
    priorTokens: prior.reduce((total, p) => total + p.usage.totalTokens, 0),
    newCalls: 0,
    start,
    end: Date.now(),
  }
}
export async function replayRecovery(report: Awaited<ReturnType<typeof recover>>, source: string) {
  const { history, target, prior } = parents()
  assert.equal(report.history, history)
  assert.equal(report.target, target.statementHash)
  assert.deepEqual(report.pins, versions)
  assert.equal(report.checker, contestWorkerHash)
  assert.deepEqual(
    report.prior,
    prior.map(({ source, usage, effort }) => ({ source, usage, effort })),
  )
  const w = report.winner
  assert(w && w.code === source && sha(source) === w.source)
  const parent = prior.find((x) => x.source === w.parent)!
  const v = await located(target, parent.proof)
  assert(!v.ok && v.log === parent.log && v.source === parent.source)
  const [first] = edits(parent.proof, v.faults)
  assert(first)
  const intermediate = render(target, first)
  if (source !== intermediate) {
    const rejected = await check(intermediate)
    const observed = report.attempts.at(-1)!.trials[0]
    assert(
      !rejected.ok &&
        rejected.source === observed.source &&
        rejected.diagnostic === observed.diagnostic,
    )
    assert(finish(first, rejected.diagnostic ?? '').some((x) => render(target, x) === source))
  }
  const trial = report.attempts.at(-1)!
  assert(
    trial.parent.source === v.source &&
      trial.trials.some((x) => x.ok && x.source === w.source && x.log === w.replay.log),
  )
  assert(w.replay.ok && w.replay.source === w.source)
  const accepted = await check(source)
  const rejected = await check(render(target, 'skip'))
  assert(
    accepted.ok &&
      accepted.log === w.replay.log &&
      !rejected.ok &&
      rejected.log.includes('unsolved goals'),
  )
  const names = [
    ...report.attempts.flatMap((x) => [x.parent.worker, ...x.trials.map((t) => t.worker)]),
    w.replay.worker,
    v.worker,
    accepted.worker,
    rejected.worker,
  ]
  assert.equal(new Set(names).size, names.length)
  return { calls: 0, report: hash(report), priorFailure: v, accepted, rejected }
}

// A run alone never earns a dashboard badge. Require a separate replay record,
// the rejected parent, the complete source and the negative control.
export function recoveredProof(base = root) {
  const dir = join(base, 'recovery-02')
  const receipt = join(base, 'receipts', 'recovery-02.json')
  if (!existsSync(receipt)) return null
  const r = read(join(dir, 'report.json')) as Awaited<ReturnType<typeof recover>>
  assert.deepEqual(read(receipt), { hash: hash(r), source: r.winner?.source ?? null })
  if (!r.winner) return null
  const replay = readdirSync(dir)
    .sort()
    .find((f) => /^replay-proofswarm-[a-f0-9-]+\.json$/.test(f))
  if (!replay) return null
  const v = read(join(dir, replay)) as Awaited<ReturnType<typeof replayRecovery>>
  const code = readFileSync(join(dir, 'proof.lean'), 'utf8')
  const w = r.winner
  const first = r.attempts.at(-1)?.trials.at(-1)
  assert.equal(code, w.code)
  assert.equal(sha(code), w.source)
  assert.deepEqual(r.pins, versions)
  assert.equal(r.checker, contestWorkerHash)
  assert(v.report === hash(r) && v.calls === 0 && r.newCalls === 0)
  assert(!v.priorFailure.ok && v.priorFailure.source === w.parent)
  assert(first?.ok && first.source === w.source && first.log === w.replay.log)
  assert(
    w.replay.ok &&
      w.replay.source === w.source &&
      v.accepted.ok &&
      v.accepted.source === w.source &&
      v.accepted.log === w.replay.log,
  )
  assert(
    !v.rejected.ok && v.rejected.log.includes('unsolved goals') && v.rejected.source !== w.source,
  )
  assert.equal(
    new Set([first.worker, w.replay.worker, v.accepted.worker, v.rejected.worker]).size,
    4,
  )
  assert.equal(
    r.priorTokens,
    r.prior.reduce((n, x) => n + x.usage.totalTokens, 0),
  )
  const writer = r.prior.find((x) => x.source === w.parent)
  assert(writer)
  return {
    id: r.id,
    code,
    source: w.source,
    priorTokens: r.priorTokens,
    priorCalls: r.prior.length,
    effort: writer.effort,
    elapsedMs: r.end - r.start,
    axioms: v.accepted.log,
  }
}
