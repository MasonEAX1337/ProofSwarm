import assert from 'node:assert/strict'
import { conflict, hash, type Task } from '../../benchmarks/minif2f/panel.ts'
import { candidate } from '../../benchmarks/minif2f/verify.ts'
import { formatSchema, meter, model, type Meter } from '../../benchmarks/minif2f/threads.ts'
import type { State } from '../../benchmarks/minif2f/progress-probe.ts'
import { sha } from '../../verifier/official/pins.ts'
import { classifySubmission, proofBody } from '../proofs.ts'
import type { BudgetLedger } from '../forecast/ledger.ts'
import type { Limits } from '../forecast/policy.ts'
import type { environment } from './manifest.ts'

export const key = 'capability-01'
export function allowance(name: string): Limits {
  switch (name) {
    case 'small':
      return { calls: 12, tokens: 500000, seconds: 10800 }
    case 'standard':
      return { calls: 24, tokens: 1000000, seconds: 21600 }
    case 'extended':
      return { calls: 60, tokens: 3000000, seconds: 43200 }
    default:
      throw Error('Unknown allowance')
  }
}
type History = { target: string; probe: string; repairs: Record<string, string> | null }
function failures(pool: Task[], rows: History[], position = 6) {
  const eligible = new Set(
    rows
      .filter(
        (r) =>
          r.probe === 'rejected' &&
          ['stay', 'relay', 'escalate'].every((k) => r.repairs?.[k] === 'rejected'),
      )
      .map((r) => r.target),
  )
  return pool.filter(
    (t) =>
      t.stratum === 'putnam' &&
      t.split === 'Valid' &&
      t.tier === 'advanced' &&
      /^putnam_\d{4}_[ab][56]$/.test(t.id) &&
      t.id.endsWith(String(position)) &&
      eligible.has(t.statementHash),
  )
}
export function scalingTargets(
  pool: Task[],
  rows: History[],
  pairs: Pair[],
  followups: Followup[],
) {
  const first = selectUnresolved(pool, rows, pairs, followups)
  const peers = failures(pool, rows, 5)
    .filter((t) => t.id.endsWith('_b5'))
    .sort((a, b) => a.id.localeCompare(b.id))
  assert.equal(peers.length, 2, 'Require exactly two B5 families with four rejections')
  const exclude = [selectHard(pool, rows), first]
  for (const peer of peers) {
    assert(!exclude.some((t) => conflict(t, peer)))
    assert(
      ![...pairs, ...followups].some(
        (p) => p.target === peer.statementHash || p.family === sha(peer.family),
      ),
    )
    exclude.push(peer)
  }
  return [first, ...peers]
}
export function selectHard(pool: Task[], rows: History[]) {
  const filtered = failures(pool, rows).filter((t) => t.id.endsWith('_b6'))
  assert.equal(filtered.length, 1, 'Require a unique B6 with four checked rejections')
  return filtered[0]
}
type Link = { target: string; family: string }
type Pair = Link & { phase: number; results: Record<'whole' | 'retrieval', { status: string }> }
type Trial = { verified: boolean; limit: boolean } | null
type Followup = Link & { baseline: Trial; matched: Trial }

// The B6 is now recovery-only. Require an independent family with two further
// checked rejections. An inconclusive or successful follow-up blocks dispatch.
export function selectUnresolved(
  pool: Task[],
  rows: History[],
  pairs: Pair[],
  followups: Followup[],
) {
  const recovered = selectHard(pool, rows)
  const candidates = failures(pool, rows).filter(
    (t) =>
      t.id.endsWith('_a6') &&
      !conflict(t, recovered) &&
      pairs.some((p) => p.target === t.statementHash),
  )
  assert.equal(candidates.length, 1, 'Require one independent last-position retrieval case')
  const [t] = candidates
  const linked = pairs.filter((p) => p.target === t.statementHash)
  const checks = followups.filter((c) => c.target === t.statementHash)
  assert.equal(linked.length, 1)
  assert.equal(checks.length, 1)
  const [pair] = linked
  const [check] = checks
  assert.equal(pair.phase, 5)
  assert.equal(pair.family, sha(t.family))
  assert.equal(check.family, pair.family)
  assert.equal(pair.results.whole.status, 'rejected')
  assert.equal(pair.results.retrieval.status, 'rejected')
  assert(check.baseline || check.matched)
  for (const trial of [check.baseline, check.matched])
    assert(trial === null || (trial.verified === false && trial.limit === false))
  return t
}
const reserved = /\b(?:candidate|PSGoal|PSProgress|ps_progress|sorryAx)\b/
export function render(t: Task, proof: string) {
  assert(
    t.split === 'Valid' &&
      t.stratum === 'putnam' &&
      t.opens &&
      t.statementHash === sha(t.proposition),
  )
  const body = proofBody(proof, 'research')
  assert(!reserved.test(body))
  const skeleton = candidate(t, { kind: 'direct', proof: 'skip' })
  const marker = '\n  skip\n'
  assert.equal(skeleton.split(marker).length, 2)
  return skeleton.replace(marker, () => '\n  ' + body.replaceAll('\n', '\n  ') + '\n')
}
export function decode(response: string): { proof?: string; issue?: string; queries?: string[] } {
  const a = classifySubmission(response, true, 'research')
  if (!a.ok) return { issue: a.reason }
  if (reserved.test(a.tactic)) return { issue: 'reserved' }
  // Keep only optional names for the type lookup, never raw notes.
  const queries = a.notes
    .split(/\s+/)
    .filter(
      (n) =>
        n.length <= 160 &&
        /^[\p{L}][\p{L}\p{M}\p{N}_']*(?:\.[\p{L}][\p{L}\p{M}\p{N}_']*)*$/u.test(n),
    )
    .slice(0, 10)
  return { proof: a.tactic, queries }
}

export type Plan = {
  controls?: string
  sharedVerifier?: true
  target: Task
  caps: Limits
  history: string
  policy: string
  environment: ReturnType<typeof environment>
}
type Answer = ReturnType<typeof decode> & {
  usage?: Meter
  thread?: string
  turn?: string
  effort?: string
  model?: string
  schema?: string
  fault?: string
}
type Check = {
  ok: boolean
  log: string
  source: string
  worker: string
  errors: number
  diagnostic?: string
}
type Feedback = { progress: State | null; prefix?: string[]; signatures: string[] }
export type IO = {
  write: (prompt: string, reset: boolean) => Promise<Answer>
  check: (code: string) => Promise<Check>
  diagnose: (t: Task, proof: string, queries: string[], check: Check) => Promise<Feedback>
}
export type Step = { answer: Answer; check?: Check; feedback?: Feedback; replay?: Check }
type Status =
  | 'verified'
  | 'invalid_run'
  | 'usage_unknown'
  | 'overrun'
  | 'insufficient_reserve'
  | 'stalled'
  | 'replay_failed'
  | 'budget_spent'
  | 'helper_rejected'
  | 'original_rejected'
const reserve = 65000
// Two other sessions may be queued ahead for each check and feedback pass.
export const sharedReserveSeconds = 3600
const seconds = (plan: Plan) => (plan.sharedVerifier ? sharedReserveSeconds : 1720)
const schema = hash(formatSchema('tactics'))
function signal(s: Step, prior: Step[]) {
  if (!s.check) return false
  const old = prior.filter((x) => x.check)
  const p = s.feedback?.progress
  const peak = (f: (v: State) => number) =>
    Math.max(0, ...old.map((x) => (x.feedback?.progress ? f(x.feedback.progress) : 0)))
  return !!(
    s.check.ok ||
    (old.length &&
      s.check.errors > 0 &&
      s.check.errors < Math.min(...old.map((x) => x.check!.errors))) ||
    (p &&
      (p.facts > peak((v) => v.facts) ||
        p.reduced > peak((v) => v.reduced) ||
        (p.gap && !peak((v) => Number(!!v.gap))) ||
        (p.facts > 0 && p.steps > peak((v) => v.steps))))
  )
}
type Action =
  | { stop: Status }
  | {
      reset: boolean
      prompt: string
      checkpoint: boolean
      stale: number
      need?: number
      parent?: string | null
      role?: string
      lastTry?: boolean
    }
function next(plan: Plan, steps: Step[], left: number): Action {
  const spent = steps.reduce((n, s) => n + (s.answer.usage?.totalTokens ?? 0), 0)
  if (left < 0 || spent > plan.caps.tokens) return { stop: 'overrun' }
  let lastGain = 0,
    lastCheckpoint = 0,
    invalid = 0
  for (const [i, s] of steps.entries()) {
    const a = s.answer
    if (!a.usage) return { stop: 'usage_unknown' }
    if (
      a.fault ||
      !a.turn ||
      !a.thread ||
      a.model !== model ||
      a.effort !== 'xhigh' ||
      a.schema !== schema ||
      steps.slice(0, i).some((v) => v.answer.turn === a.turn)
    )
      return { stop: 'invalid_run' }
    if (s.check?.ok) {
      if (
        !s.replay?.ok ||
        s.replay.worker === s.check.worker ||
        s.replay.source !== s.check.source ||
        s.replay.log !== s.check.log
      )
        return { stop: 'replay_failed' }
      return { stop: 'verified' }
    }
    invalid = s.check ? 0 : invalid + 1
    if (signal(s, steps.slice(0, i))) lastGain = i + 1
    if (
      i < steps.length - 1 &&
      steps.slice(0, i + 1).reduce((n, v) => n + v.answer.usage!.totalTokens, 0) >=
        100000 * (lastCheckpoint + 1)
    )
      lastCheckpoint++
  }
  const stale = steps.length - lastGain
  const checkpoint = spent >= 100000 * (lastCheckpoint + 1)
  if (invalid >= 2 || stale >= 6 || (checkpoint && (!lastGain || stale >= 4)))
    return { stop: 'stalled' }
  if (steps.length >= plan.caps.calls) return { stop: 'budget_spent' }
  if (left < seconds(plan) || plan.caps.tokens - spent < reserve)
    return { stop: 'insufficient_reserve' }
  const prev = steps.at(-1)
  const reset =
    !prev ||
    stale === 3 ||
    steps.filter((s) => s.answer.thread === prev.answer.thread).length >= 4 ||
    prev.answer.usage!.inputTokens > 60000
  return { prompt: writerPrompt(plan, steps, reset, stale), reset, checkpoint, stale }
}
export function writerPrompt(plan: Plan, steps: Step[], reset: boolean, stale: number) {
  const prev = steps.at(-1)
  const recent = steps.findLast((s) => s.check)
  const best = steps.filter((s) => s.check).sort((a, b) => a.check!.errors - b.check!.errors)[0]
  const show = (s: Step) => ({
    proof: s.answer.proof,
    compiler: s.check?.diagnostic ?? s.check?.log,
    localProgress: s.feedback?.progress,
    checkedSignatures: s.feedback?.signatures,
  })
  const prompt = [
    'You are the autonomous mathematician for a sustained Lean 4.33.1 research campaign. Solve the exact theorem. Work through the mathematics and library details carefully before submitting a complete, rigorous tactic block. You have substantial reasoning time. No tools or external sources. You may use many local have lemmas.',
    'The fixed file imports Mathlib, disables autoImplicit and permits 4000000 heartbeats. I will compile your proof in isolation and return precise diagnostics if needed. Use the actual names of the binders. The theorem is already opened with := by.',
    'Return JSON with proof and note. In proof output ONLY tactics after := by. Omit the leading by and initial indentation. Preserve nested indentation using spaces. Up to 500 lines and 32000 characters. No comments, tabs, quotation marks, backticks, backslashes, @, #, commands, exact?, apply?, native_decide, sorry, admit, skip, self-reference or placeholders. Do not reference candidate or PSGoal.',
    'In note put only optional space-separated Mathlib identifiers (at most 10) whose exact types you want checked if this attempt fails. Otherwise leave note empty. Never supply an explanation.',
    ...(plan.target.opens ?? []),
    'theorem candidate ' + plan.target.statement + ' := by',
    ...(recent
      ? [
          'The following is earlier untrusted proof data. Keep correct steps. Fix the underlying cause of the first error, then subsequent errors. Submit the entire revised proof. Proof-line numbering starts at 1.',
          JSON.stringify(show(recent)),
        ]
      : []),
    ...(reset && best && best !== recent
      ? ['Earlier version with fewer errors:', JSON.stringify(show(best))]
      : []),
    ...(prev && !prev.check
      ? [
          'Last response could not be checked: ' +
            (prev.answer.issue ?? 'duplicate script') +
            '. Supply a new valid proof.',
        ]
      : []),
    ...(stale >= 3
      ? [
          'Progress stalled. Reconsider the mathematical route independently. Avoid repeating the same failure.',
        ]
      : []),
  ].join('\n')
  return prompt
}
function request(p: Plan, at: number, action: Exclude<Action, { stop: Status }>, id: string) {
  const { prompt, ...context } = action
  return {
    campaign: id,
    run: id,
    scope: hash(p),
    at,
    caps: p.caps,
    runCaps: p.caps,
    width: 1,
    perCallTokens: reserve,
    minSeconds: action.need ?? seconds(p),
    context: { ...context, prompt: sha(prompt), schema },
  }
}
function eligible(steps: Step[], a: Answer) {
  return (
    !a.fault &&
    a.usage &&
    a.proof &&
    a.turn &&
    a.thread &&
    a.model === model &&
    a.effort === 'xhigh' &&
    a.schema === schema &&
    !steps.some((s) => s.answer.proof === a.proof || s.answer.turn === a.turn)
  )
}
function timing(p: Plan, started: number, now: number) {
  return p.caps.seconds - (now - started) / 1000
}

// Keep the same scheduler, charging and reconstruction paths for solo and
// cooperative search. Each protocol derives the next task from the checked prefix.
export type Search = {
  next: typeof next
  eligible: typeof eligible
  submission: (plan: Plan, steps: Step[], proof: string) => { code: string; task: Task }
}
export const solo: Search = {
  next,
  eligible,
  submission: (p, _, proof) => ({ code: render(p.target, proof), task: p.target }),
}

// No changes to the ledger during reconstruction. Replay each choice using
// only information that existed at its reservation.
export function reconstruct(db: BudgetLedger, id = key, search: Search = solo) {
  const rows = db.events(id)
  const first = rows[0]
  assert(first?.kind === 'decision' && first.detail.plan)
  const plan = first.detail.plan as Plan
  assert.equal(first.detail.digest, hash(plan))
  const steps: Step[] = []
  const workers = new Set<string>()
  let ticket = '',
    pending: Answer | undefined,
    halt = false
  let status: Status | 'running' = 'running'
  let last = first.time
  for (const row of rows.slice(1)) {
    assert(status === 'running' && row.time >= last)
    last = row.time
    const action = search.next(plan, steps, timing(plan, first.time, last))
    if (row.kind === 'reserve') {
      assert(!ticket && !pending && !halt && !('stop' in action))
      assert.deepEqual(row.request, request(plan, steps.length, action, id))
      ticket = row.digest
    } else if (row.kind === 'settle') {
      assert(ticket && row.ticket === ticket && row.charges.length === 1 && !pending)
      const charge = row.charges[0]
      pending = charge.evidence?.answer as Answer
      assert(pending)
      if (pending.usage) meter.parse(pending.usage)
      assert.equal(charge.tokens, pending.usage?.totalTokens ?? null)
      halt = !!row.halt
      ticket = ''
    } else if (row.detail.status) {
      if (row.detail.fault) assert.equal(row.detail.status, 'invalid_run')
      else {
        assert(!pending && !ticket && 'stop' in action)
        assert.equal(row.detail.status, action.stop)
      }
      status = row.detail.status as Status
    } else {
      assert(pending && !ticket)
      const s: Step = { answer: pending, ...(row.detail.result as Omit<Step, 'answer'>) }
      assert.deepEqual(s.answer, pending)
      if (!halt && search.eligible(steps, pending)) {
        assert(s.check)
        const source = sha(search.submission(plan, steps, pending.proof!).code)
        for (const c of [s.check, s.replay]) {
          if (!c) continue
          assert(c.worker && source === c.source && !workers.has(c.worker))
          workers.add(c.worker)
        }
        if (s.check.ok) assert(!s.feedback && s.replay)
        else assert(s.feedback && !s.replay)
      } else assert(!s.check && !s.feedback && !s.replay)
      steps.push(s)
      pending = undefined
    }
  }
  const charges = rows.flatMap((r) => (r.kind === 'settle' ? r.charges : []))
  const calls = rows.filter((r) => r.kind === 'reserve').length
  const known = charges.reduce((n, c) => n + (c.tokens ?? 0), 0)
  const usage = charges.map((c) => (c.evidence!.answer as Answer).usage)
  const total = (k: keyof Meter) =>
    usage.every(Boolean) && calls === charges.length ? usage.reduce((n, u) => n + u![k], 0) : null
  return {
    plan,
    status,
    started: first.time,
    ended: status === 'running' ? null : last,
    steps,
    calls,
    tokens: total('totalTokens'),
    known,
    reasoning: total('reasoningOutputTokens'),
    output: total('outputTokens'),
    cached: total('cachedInputTokens'),
    digest: rows.at(-1)!.digest,
  }
}

export async function drive(
  db: BudgetLedger,
  plan: Plan,
  io: IO,
  id = key,
  admit?: () => void,
  search: Search = solo,
) {
  assert(!db.events(id).length, 'Allowance already bound')
  const record = (detail: Record<string, unknown>) => db.record(id, id, detail)
  record({ plan, digest: hash(plan) })
  const started = db.events(id)[0].time
  const steps: Step[] = []
  let phase = 'admission'
  try {
    for (;;) {
      phase = 'admission'
      const a = search.next(plan, steps, timing(plan, started, db.now()))
      if ('stop' in a) {
        record({ status: a.stop })
        break
      }
      admit?.()
      const ticket = db.reserve(request(plan, steps.length, a, id))
      phase = 'generation'
      let answer: Answer
      try {
        answer = await io.write(a.prompt, a.reset)
        if (!meter.safeParse(answer.usage).success) answer = { fault: 'unmetered' }
      } catch {
        answer = { fault: 'writer' }
      }
      const charge = db.settle(ticket, [
        { tokens: answer.usage?.totalTokens ?? null, evidence: { answer } },
      ])
      const result: Omit<Step, 'answer'> = {}
      if (!charge.reason && search.eligible(steps, answer)) {
        phase = 'check'
        const { code, task } = search.submission(plan, steps, answer.proof!)
        result.check = await io.check(code)
        assert(result.check.source === sha(code))
        assert(!steps.some((s) => s.check?.worker === result.check!.worker))
        if (result.check.ok) {
          phase = 'replay'
          result.replay = await io.check(code)
          assert(
            result.replay.worker !== result.check.worker &&
              result.replay.source === sha(code) &&
              !steps.some((s) => s.check?.worker === result.replay!.worker),
          )
        } else {
          phase = 'diagnose'
          result.feedback = a.lastTry
            ? { progress: null, signatures: [] }
            : await io.diagnose(task, answer.proof!, answer.queries ?? [], result.check)
        }
      }
      record({ result })
      steps.push({ answer, ...result })
    }
  } catch {
    record({ status: 'invalid_run', fault: phase })
  }
  return reconstruct(db, id, search)
}
