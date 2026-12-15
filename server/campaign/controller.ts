import assert from 'node:assert/strict'
import { BudgetLedger } from '../forecast/ledger.ts'
import { type Candidate, type Manifest, hash, id, reserve, validate } from './manifest.ts'
import { category, decide } from './decide.ts'
import { sha } from '../../verifier/official/pins.ts'

export type Task = {
  key: string
  role: string
  slot: number
  agent: string
  wave: number
  statement: string
  dependencies: string[]
  parents: number[]
  prompt: string
  format?: 'tactics'
}
export type Job = Pick<Task, 'slot' | 'role' | 'key' | 'statement' | 'dependencies'> & {
  proof: string
}
export type Reply = {
  proof?: string
  issue?: string
  thread?: string
  turn?: string
  output?: number
  cached?: number
  tokens: number | null
  error?: string
  observedModel?: string | null
  observedEffort?: string | null
}
type Attempt = Omit<Task, 'prompt'> & Reply & { promptHash: string; started: number; ended: number }
export type Verdict = { ok: boolean; code: string; log: string; worker: string; receipt: unknown }
export type Check = Job & Verdict & { started: number; ended: number; sourceHash: string }
export type Probe = {
  eligible: boolean
  graph: boolean
  evidence: string
  controls?: unknown
  reason?: string
  definitions?: string
  statement?: string
}
export type IO = {
  probe: (target: Candidate, timeout: number) => Promise<Probe>
  write: (task: Task, timeout: number, target: Candidate) => Promise<Reply>
  check: (
    job: Job,
    target: Candidate,
    helpers: Check[],
    timeout: number,
    prior?: Check,
  ) => Promise<Verdict>
  checkpoint?: (point: string) => void
}
export class Crashed extends Error {}
type Status =
  | 'ready'
  | 'running'
  | 'paused'
  | 'verified_in_budget'
  | 'stopped_with_evidence'
  | 'operator_stopped'
  | 'interrupted'
  | 'blocked_preflight'
  | 'invalid_run'
  | 'outside_budget'
export const terminal = (s: Status) => !['ready', 'running', 'paused'].includes(s)
type Decision = {
  at: number
  reason: string
  alternative: string
  slots: number[]
  visible: string[]
  remaining: Balance
  protectedCalls: number
  minSeconds: number
}
type Balance = { calls: number; tokens: number | null; seconds: number }
export type Report = {
  plan: Manifest
  status: Status
  reason: string
  started: number
  ended?: number
  digest: string
  target?: Candidate
  graph: boolean
  probes: (Probe & { id: string; started: number; ended: number })[]
  decisions: Decision[]
  attempts: Attempt[]
  checks: Check[]
  requested?: 'pause' | 'stop'
  pending: boolean
  waves: number
  calls: number
  tokens: number | null
  remaining: Balance
  solved: number
}
type Event = {
  plan?: Manifest
  state?: Status
  reason?: string
  probe?: Report['probes'][number]
  selected?: Candidate
  definitionsHash?: string
  graph?: boolean
  decision?: Decision
  check?: Check
  command?: 'pause' | 'stop' | 'resume'
  answer?: Attempt
}
export function reconstruct(ledger: BudgetLedger): Report {
  return snapshot(ledger.events(id), ledger.now())
}
export function snapshot(rows: ReturnType<BudgetLedger['events']>, now: number): Report {
  const first = rows[0]
  if (first?.kind !== 'decision' || !first.detail.plan) throw Error('Campaign not started.')
  const plan = first.detail.plan as Manifest
  validate(plan)
  const r: Report = {
    plan,
    status: 'ready',
    reason: 'Awaiting selection',
    started: first.time,
    graph: false,
    probes: [],
    decisions: [],
    attempts: [],
    checks: [],
    waves: 0,
    calls: 0,
    tokens: 0,
    remaining: { ...plan.caps },
    digest: rows.at(-1)!.digest,
    pending: false,
    solved: 0,
  }
  for (const row of rows) {
    if (row.kind === 'reserve') {
      r.calls += row.request.width
      r.pending = true
      r.waves++
    } else if (row.kind === 'settle') {
      r.pending = false
      for (const c of row.charges) {
        r.tokens = r.tokens === null || c.tokens === null ? null : r.tokens + c.tokens
        r.attempts.push(c.evidence!.attempt as Attempt)
      }
    } else {
      const e = row.detail as Event
      if (e.state) {
        r.status = e.state
        r.reason = e.reason!
        if (terminal(e.state)) r.ended = row.time
      }
      if (e.probe) r.probes.push(e.probe)
      if (e.selected) {
        r.target = e.selected
        r.graph = !!e.graph
      }
      if (e.command && r.requested !== 'stop')
        r.requested = e.command === 'resume' ? undefined : e.command
      if (e.decision) r.decisions.push(e.decision)
      if (e.check) r.checks.push(e.check)
    }
  }
  if (r.pending) r.tokens = null
  r.remaining = {
    calls: plan.caps.calls - r.calls,
    seconds: Math.max(0, (r.started + plan.caps.seconds * 1000 - (r.ended ?? now)) / 1000),
    tokens: r.tokens === null ? null : plan.caps.tokens - r.tokens,
  }
  r.solved = Number(r.status === 'verified_in_budget')
  return r
}

// SQLite arbitrates CLI, HTTP and duplicate tabs. A stale PID permits inspection
// and recovery of settled work, never redispatch of an uncertain reservation.
export class Campaign {
  ledger: BudgetLedger
  io: IO
  constructor(ledger: BudgetLedger, io: IO) {
    this.ledger = ledger
    this.io = io
    ledger.db.exec(
      'CREATE TABLE IF NOT EXISTS campaign_owner (name TEXT PRIMARY KEY,pid INTEGER NOT NULL)',
    )
  }
  private acquire() {
    const db = this.ledger.db
    const owner = db.prepare('SELECT pid FROM campaign_owner WHERE name=?').get(id)
    if (owner) {
      try {
        process.kill(Number(owner.pid), 0)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ESRCH')
          db.prepare('DELETE FROM campaign_owner WHERE name=? AND pid=?').run(id, owner.pid)
      }
    }
    if (
      !db.prepare('INSERT OR IGNORE INTO campaign_owner VALUES(?,?)').run(id, process.pid).changes
    )
      throw Error('Campaign already running.')
  }
  private release() {
    this.ledger.db.prepare('DELETE FROM campaign_owner WHERE name=? AND pid=?').run(id, process.pid)
  }
  private log(e: Event) {
    this.ledger.record(id, id, e)
  }
  read() {
    return reconstruct(this.ledger)
  }
  create(plan: Manifest) {
    validate(plan)
    this.acquire()
    try {
      if (this.ledger.events(id).length)
        throw Error('The single campaign allowance is already bound.')
      this.log({ plan, state: 'ready', reason: 'Manifest sealed' })
    } finally {
      this.release()
    }
  }
  control(command: 'pause' | 'stop') {
    if (terminal(this.read().status)) throw Error('Campaign already closed.')
    this.log({ command })
  }
  private freezeClock() {
    const clock = this.ledger.now
    const observed = clock(),
      last = this.ledger.events(id).at(-1)!.time
    // The incident is anchored to the last known time. Never append a backdated row.
    this.ledger.now = () => last
    try {
      return this.close('interrupted', 'Clock regressed by ' + (last - observed) + ' ms. Frozen.')
    } finally {
      this.ledger.now = clock
    }
  }
  private close(state: Status, reason: string) {
    if (
      (state === 'verified_in_budget' || state === 'stopped_with_evidence') &&
      this.read().remaining.seconds <= 0
    )
      state = 'outside_budget'
    this.log({ state, reason })
    return this.read()
  }
  private recover() {
    const rows = this.ledger.events(id)
    const last = rows.findLastIndex((row) => row.kind === 'reserve')
    const ticket = rows[last]
    assert(ticket?.kind === 'reserve')
    const attempts = rows
      .slice(last + 1)
      .flatMap((row) =>
        row.kind === 'decision' && row.detail.answer ? [row.detail.answer as Attempt] : [],
      )
      .sort((a, b) => a.slot - b.slot)
    if (
      attempts.length !== ticket.request.width ||
      attempts.some((a, i) => a.slot !== ticket.request.at + i + 1)
    )
      return false
    this.ledger.settle(
      {
        campaign: id,
        digest: ticket.digest,
        start: ticket.time,
        deadline: rows[0].time + ticket.request.caps.seconds * 1000,
        remaining: ticket.request.caps,
      },
      attempts.map((attempt) => ({ tokens: attempt.tokens, evidence: { attempt } })),
    )
    return true
  }
  private async dispatch(r: Report, choice: ReturnType<typeof decide>) {
    const { tasks, minSeconds, protectedCalls } = choice
    this.io.checkpoint?.('before_dispatch')
    const latest = this.read()
    if (latest.requested) return
    const left = latest.remaining
    if (
      left.calls < tasks.length + protectedCalls ||
      (left.tokens ?? 0) < (tasks.length + protectedCalls) * reserve ||
      left.seconds < minSeconds
    )
      throw Error('Reserve no longer fits.')
    const ticket = this.ledger.reserve({
      campaign: id,
      run: id,
      scope: r.plan.digest,
      at: r.calls,
      caps: r.plan.caps,
      runCaps: r.plan.caps,
      width: tasks.length,
      perCallTokens: reserve,
      minSeconds,
      context: {
        keys: tasks.map((t) => id + '/' + t.wave + '/' + t.slot),
        tasks: tasks.map(({ prompt, ...task }) => ({ ...task, promptHash: sha(prompt) })),
        visible: hash(r.checks),
        protectedCalls,
      },
    })
    this.io.checkpoint?.('reserved')
    const now = this.ledger.now
    const answers = await Promise.allSettled(
      tasks.map(async (task) => {
        const started = now()
        let answer: Reply
        try {
          answer = await this.io.write(
            task,
            Math.min(120000, ticket.deadline - started - 390000),
            r.target!,
          )
        } catch {
          answer = { error: 'provider', tokens: null }
        }
        const { prompt, ...metadata } = task
        const attempt = { ...metadata, ...answer, started, ended: now(), promptHash: sha(prompt) }
        this.log({ answer: attempt })
        return attempt
      }),
    )
    const settled = answers.map((x) => {
      if (x.status === 'rejected') throw x.reason
      return x.value
    })
    this.io.checkpoint?.('persisted')
    this.ledger.settle(
      ticket,
      settled.map((attempt) => ({ tokens: attempt.tokens, evidence: { attempt } })),
    )
    this.io.checkpoint?.('settled')
  }
  private async verify(r: Report, job: Job, prior?: Check) {
    const started = this.ledger.now()
    const timeout = Math.min(
      job.key === 'goal' ? 180000 : 120000,
      Math.floor(r.remaining.seconds * 1000),
    )
    assert(timeout > 0)
    const deps = job.dependencies.map((key) => r.checks.find((c) => c.ok && c.key === key)!)
    assert(deps.every(Boolean))
    const v = await this.io.check(job, r.target!, deps, timeout, prior)
    this.log({
      check: { ...job, ...v, sourceHash: sha(v.code), started, ended: this.ledger.now() },
    })
  }
  async drive(): Promise<Report> {
    this.acquire()
    const now = this.ledger.now
    try {
      const first = this.read()
      if (terminal(first.status)) return first
      if (now() < this.ledger.events(id).at(-1)!.time) return this.freezeClock()
      if (first.status === 'paused' && first.requested !== 'stop') this.log({ command: 'resume' })
      this.log({ state: 'running', reason: 'Checking eligibility and remaining allowance' })
      while (true) {
        const r = this.read()
        if (r.pending && this.recover()) continue
        if (r.pending)
          return this.close(
            'interrupted',
            'Uncertain dispatch. Reservation retained, usage unknown.',
          )
        if (r.tokens === null)
          return this.close('interrupted', 'Missing usage. No automatic resubmission.')
        const deadline = r.started + r.plan.caps.seconds * 1000
        if (r.tokens > r.plan.caps.tokens || now() > deadline)
          return this.close('outside_budget', 'Joint allowance exceeded.')
        if (
          r.attempts.some(
            (a) =>
              (a.error && a.error !== 'format') ||
              (a.observedModel && a.observedModel !== r.plan.environment.model) ||
              (a.observedEffort && a.observedEffort !== r.plan.effort),
          )
        )
          return this.close('invalid_run', 'Provider or configuration error. No retry.')
        if (r.requested === 'stop') return this.close('operator_stopped', 'Stopped by operator.')
        if (r.requested === 'pause')
          return this.close('paused', 'Paused at a durable boundary. Deadline continues.')
        if (!r.target) {
          const valid = r.probes.find((p) => p.eligible && p.graph)
          const next = r.plan.candidates[r.probes.length]
          if (!valid && next && r.remaining.seconds > 510) {
            const started = now()
            const result = await this.io.probe(next, Math.min(360000, deadline - started - 510000))
            this.log({ probe: { ...result, id: next.id, started, ended: now() } })
            continue
          }
          const pick = valid ?? r.probes.find((p) => p.eligible)
          if (!pick)
            return this.close(
              'blocked_preflight',
              'No verified statement packet fits the remaining allowance.',
            )
          const candidate = r.plan.candidates.find((c) => c.id === pick.id)!
          this.log({
            selected: {
              ...candidate,
              definitions: pick.definitions ?? '',
              statement: pick.statement ?? candidate.statement,
            },
            definitionsHash: sha(pick.definitions ?? ''),
            graph: pick.graph,
            reason: 'First feasible candidate in the sealed order',
          })
          continue
        }
        const replay = r.checks.find((c) => c.role === 'replay')
        if (replay) {
          const prior = r.checks.findLast((c) => c.role !== 'replay' && c.key === 'goal')!
          if (
            replay.sourceHash !== prior.sourceHash ||
            prior.worker === replay.worker ||
            prior.ok !== replay.ok ||
            (!prior.ok && category(prior.log) !== category(replay.log))
          )
            return this.close('invalid_run', 'Independent replay disagreed.')
          if (now() > deadline) return this.close('outside_budget', 'Replay returned late.')
          if (
            !prior.ok &&
            !r.checks.some((c) => c.key === 'goal' && c.role !== 'replay' && c.slot > 0)
          )
            return this.close('invalid_run', 'Missing live whole-proof evidence.')
          return replay.ok
            ? this.close('verified_in_budget', 'Original theorem accepted twice in fresh workers.')
            : this.close('stopped_with_evidence', r.decisions.at(-1)!.reason)
        }
        const accepted = r.checks.find((c) => c.key === 'goal' && c.ok)
        const next = r.attempts.find((a) => a.proof && !r.checks.some((c) => c.slot === a.slot))
        if (!accepted && next && r.remaining.seconds >= (next.key === 'goal' ? 360 : 300)) {
          const { key, slot, role, dependencies, statement } = next
          await this.verify(r, { key, slot, role, dependencies, statement, proof: next.proof! })
          continue
        }
        if (!accepted && !next) {
          const choice = decide(r)
          this.log({
            decision: {
              at: now(),
              reason: choice.reason,
              alternative: choice.alternative,
              slots: choice.tasks.map((t) => t.slot),
              visible: r.checks.map((c) => c.sourceHash),
              remaining: r.remaining,
              minSeconds: choice.minSeconds,
              protectedCalls: choice.protectedCalls,
            },
          })
          if (choice.compose) {
            await this.verify(r, choice.compose)
            continue
          }
          if (choice.tasks.length) {
            await this.dispatch(r, choice)
            continue
          }
        }
        const prior = accepted ?? r.checks.findLast((c) => c.key === 'goal')
        if (!prior || r.remaining.seconds < 180)
          return this.close('invalid_run', 'No complete check or replay opportunity.')
        if (next && !accepted)
          this.log({
            decision: {
              at: now(),
              reason: 'Only the decisive replay fits.',
              alternative: 'Attempt another candidate.',
              slots: [],
              visible: r.checks.map((c) => c.sourceHash),
              remaining: r.remaining,
              minSeconds: 180,
              protectedCalls: 0,
            },
          })
        this.io.checkpoint?.('replay')
        const { key, slot, dependencies, statement, proof } = prior
        await this.verify(r, { key, slot, dependencies, statement, proof, role: 'replay' }, prior)
      }
    } catch (e) {
      if (e instanceof Crashed) throw e
      const r = this.read()
      if (terminal(r.status)) return r
      if (now() < this.ledger.events(id).at(-1)!.time) return this.freezeClock()
      return this.close(
        r.pending ? 'interrupted' : 'invalid_run',
        'Verifier or accounting fault. Inspect local evidence before any new experiment.',
      )
    } finally {
      this.release()
    }
  }
}
