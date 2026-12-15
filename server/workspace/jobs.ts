import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { describe, starter, type Submission } from '../../theorem.ts'
import { writerSeconds, type Diagnostic, type Verified } from '../../workspace.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { model, InferenceFault } from '../adapters.ts'
import { BudgetLedger } from '../forecast/ledger.ts'
import { contestWorkerHash } from '../mathlib.ts'
import { classifySubmission, proofBody } from '../proofs.ts'
import { checkProof, render, type Stage, type Worker } from './check.ts'
import { generate, live, submission, workspaceService } from './service.ts'

const plan = z
  .object({
    entries: z.array(submission).min(1).max(12),
    strategy: z.enum(['local', 'repair', 'search']),
    calls: z.int().min(0).max(12),
    tokens: z.int().min(0).max(1000000),
    seconds: z.int().min(1).max(3600),
    consent: z.boolean(),
  })
  .strict()
const reserve = 20000
const scope = sha(JSON.stringify({ versions, contestWorkerHash, model, revision: 1 }))
type Item = Submission & {
  source: string
  attempts: number
  checked: boolean
  eligible: boolean
  reason: string
  previous: string
  seen: string[]
  diagnostic?: Diagnostic
  verified?: Verified
}
type Job = {
  id: string
  scope: string
  model: string
  mathlib: string
  strategy: z.infer<typeof plan>['strategy']
  caps: { calls: number; tokens: number; seconds: number }
  started: number
  ended?: number
  state: 'running' | 'paused' | 'stopped' | 'verified' | 'exhausted' | 'blocked'
  reason: string
  items: Item[]
}
type Step = { index: number; kind: 'check' | 'repair' | 'alternative' }
function next(job: Job): Step | undefined {
  const unchecked = job.items.findIndex((item) => !item.checked)
  if (unchecked !== -1) return { index: unchecked, kind: 'check' }
  if (job.strategy === 'local') return
  const candidates = job.items
    .map((item, index) => ({ item, index }))
    .filter(
      ({ item }) =>
        item.eligible && !item.verified && (job.strategy === 'search' || !item.attempts),
    )
  const choice = candidates.sort((a, b) => a.item.attempts - b.item.attempts)[0]
  if (choice) return { index: choice.index, kind: choice.item.attempts ? 'alternative' : 'repair' }
}
function finish(job: Job, state: Job['state'], reason: string, now: number) {
  job.state = state
  job.reason = reason
  if (state !== 'paused' && state !== 'running') job.ended = now
}
const noTime = 'Wall-clock allowance exhausted.'
export class Searches {
  ledger: BudgetLedger
  deps: typeof live
  active?: { job: Job; request?: 'pause' | 'stop' }
  constructor(ledger: BudgetLedger, deps = live) {
    this.ledger = ledger
    this.deps = deps
  }
  private record(job: Job) {
    this.ledger.record(job.id, job.id, { snapshot: job })
  }
  create(data: unknown) {
    const input = plan.parse(data)
    const { calls, tokens, seconds, strategy, entries } = input
    if (
      strategy === 'local'
        ? calls || tokens || input.consent
        : !calls || !input.consent || tokens < reserve || seconds < 31
    )
      throw Error(
        'Choose local only or explicitly approve calls, at least 20,000 tokens and 31 seconds.',
      )
    const sources = new Set<string>()
    const items = entries.map((entry) => {
      describe(entry.id)
      const previous = proofBody(entry.proof.trim() || starter)
      const source = sha(render(entry.id, previous))
      if (sources.has(source)) throw Error('Remove duplicate drafts before searching.')
      sources.add(source)
      return {
        ...entry,
        previous,
        source,
        attempts: 0,
        checked: false,
        reason: 'Awaiting local check.',
        seen: [sha(previous)],
        eligible: false,
      }
    })
    const job: Job = {
      id: randomUUID(),
      scope,
      model,
      mathlib: versions.mathlib,
      strategy,
      caps: { calls, tokens, seconds },
      started: this.ledger.now(),
      state: 'paused',
      reason: 'Ready for the local check.',
      items,
    }
    this.record(job)
    return job.id
  }
  // Ledger rows are authoritative even if the process died between reservation,
  // provider response, verification and the next saved snapshot.
  read(id: string) {
    const rows = this.ledger.events(id)
    const snapshot = rows.findLast((row) => row.kind === 'decision')
    if (!snapshot || snapshot.kind !== 'decision') throw Error('Unknown search.')
    const job = snapshot.detail.snapshot as Job
    const running = this.active?.job.id === id
    const charges = rows.flatMap((row) => (row.kind === 'settle' ? row.charges : []))
    const calls = rows.filter((r) => r.kind === 'reserve').length
    const tokens =
      charges.some((c) => c.tokens === null) || charges.length < calls
        ? null
        : charges.reduce((n, c) => n + c.tokens!, 0)
    const now = this.ledger.now()
    const deadline = job.started + job.caps.seconds * 1000
    const remaining = {
      calls: job.caps.calls - calls,
      tokens: tokens === null ? null : job.caps.tokens - tokens,
      seconds: Math.max(0, (deadline - (job.ended ?? now)) / 1000),
    }
    const stale =
      scope !== job.scope ||
      job.items.some((x) => x.source !== sha(render(x.id, proofBody(x.proof.trim() || starter))))
    if (stale)
      finish(
        job,
        'blocked',
        'The environment or statement changed. Start a fresh local check.',
        now,
      )
    else if (!job.ended && !running) {
      const last = rows.at(-1)!
      if (last.kind !== 'decision' || tokens === null)
        finish(
          job,
          'blocked',
          'Interrupted model attempt. Its reservation remains charged. Review the record.',
          last.time,
        )
      else if (now < last.time)
        finish(job, 'blocked', 'Clock moved backwards. Review the record.', now)
      else if (!remaining.seconds) finish(job, 'exhausted', noTime, deadline)
      else if (job.state === 'running')
        finish(
          job,
          'paused',
          'Runner restarted. Resume manually with the remaining allowance.',
          now,
        )
    }
    if (job.ended !== undefined) remaining.seconds = Math.max(0, (deadline - job.ended) / 1000)
    const action = !job.ended ? next(job) : undefined
    const spent = job.items.map((_, index) => {
      const held = rows.filter(
        (row) => row.kind === 'reserve' && row.request.context.index === index,
      ).length
      const paid = charges.filter((charge) => charge.evidence?.index === index)
      return {
        calls: held,
        tokens:
          paid.length !== held || paid.some((c) => c.tokens === null)
            ? null
            : paid.reduce((n, c) => n + c.tokens!, 0),
      }
    })
    return {
      spent,
      job,
      remaining,
      calls,
      tokens,
      stale,
      action,
      requested: running ? this.active?.request : undefined,
      receipts: rows.filter((row) => row.kind !== 'decision'),
      digest: rows.at(-1)!.digest,
    }
  }
  control(id: string, action: 'pause' | 'stop') {
    if (this.active?.job.id === id) {
      if (this.active.request !== 'stop') this.active.request = action
      return
    }
    const { job } = this.read(id)
    if (job.state !== 'paused' || action !== 'stop') throw Error('Search is not running.')
    finish(job, 'stopped', 'Stopped by user.', this.ledger.now())
    this.record(job)
  }
  async drive(id: string, stage: Stage = () => {}) {
    const { job } = this.read(id)
    if (job.state !== 'paused' || this.active) throw Error('Search cannot resume.')
    this.active = { job }
    const left = () => Math.floor(job.started + job.caps.seconds * 1000 - this.ledger.now())
    const timeout = (ms: number) => {
      if (left() <= 0) throw Error(noTime)
      return Math.min(ms, left())
    }
    const worker: Worker = async (file, ms) => {
      const result = await this.deps.worker(file, timeout(ms))
      // Process cleanup and transport can outlive the worker timeout.
      if (left() < 0) throw Error(noTime)
      return result
    }
    const deps = this.deps
    const local = workspaceService({
      ...deps,
      worker,
      find: (target, proof, d, name, show) =>
        deps.find(target, proof, d, name, show, worker, timeout(180000)),
    })
    const end = (state: Job['state'], reason: string) =>
      finish(job, state, reason, this.ledger.now())
    try {
      job.state = 'running'
      while (!job.ended) {
        const step = next(job)
        if (job.items.every((x) => x.verified)) {
          end('verified', 'Every theorem passed both checks.')
          break
        }
        if (left() <= 0) {
          end('exhausted', noTime)
          break
        }
        if (!step) {
          end('exhausted', 'No further eligible attempts under this strategy.')
          break
        }
        const { calls, tokens } = this.read(id)
        if (step.kind !== 'check') {
          if (calls >= job.caps.calls) {
            end('exhausted', 'Call allowance exhausted.')
            break
          }
          if (tokens === null || job.caps.tokens - tokens < reserve) {
            end('exhausted', 'Insufficient tokens for another reservation.')
            break
          }
          if (left() < 31000) {
            end('exhausted', 'The remaining time is reserved for verification.')
            break
          }
        }
        if (this.active.request) {
          end(
            this.active.request === 'stop' ? 'stopped' : 'paused',
            this.active.request === 'stop'
              ? 'Stopped by user.'
              : 'Paused between attempts. The clock continues.',
          )
          break
        }
        const item = job.items[step.index]
        const show: Stage = (msg) => {
          job.reason = msg
          stage(msg)
        }
        show('Working on ' + describe(item.id).symbol)
        this.record(job)
        if (step.kind === 'check') {
          const result = await local('repair', { id: item.id, proof: item.previous }, show)
          item.checked = true
          item.diagnostic = result.diagnostic
          if (result.status === 'verified') {
            item.verified = result.verified
            item.reason = 'Verified locally.'
          } else {
            item.eligible = !!result.ticket && !!result.diagnostic
            item.reason = result.reason
            if (result.reason.startsWith('Could not complete')) {
              end(left() <= 0 ? 'exhausted' : 'blocked', left() <= 0 ? noTime : result.reason)
              break
            }
          }
          continue
        }
        if (!(await deps.connected())) {
          end('paused', 'ChatGPT login required. No call was reserved.')
          break
        }
        if (this.active.request) continue
        const ms = Math.min(writerSeconds * 1000, left() - 30000)
        if (ms < 1000) {
          end('exhausted', noTime)
          break
        }
        const ticket = this.ledger.reserve({
          campaign: id,
          run: id,
          scope,
          at: calls,
          caps: job.caps,
          runCaps: job.caps,
          width: 1,
          perCallTokens: reserve,
          minSeconds: 31,
          context: {
            index: step.index,
            kind: step.kind,
            source: item.source,
            previous: sha(item.previous),
            model,
          },
        })
        item.attempts++
        show('Waiting for one ChatGPT writer call')
        let answer = '',
          meter: number | null = null
        try {
          const result = await generate(
            deps.write,
            item.id,
            item.previous,
            item.diagnostic!,
            ms,
            step.kind === 'alternative',
          )
          meter = result.metadata.tokens || null
          answer = result.response
        } catch (error) {
          if (error instanceof InferenceFault) meter = error.meter?.tokens ?? null
        }
        const settlement = this.ledger.settle(ticket, [
          { tokens: meter, evidence: { index: step.index, source: item.source } },
        ])
        if (settlement.reason) {
          end('blocked', 'Meter stopped this search (' + settlement.reason + '). No retry.')
          break
        }
        const parsed = classifySubmission(answer, true)
        if (!parsed.ok || item.seen.includes(sha(parsed.tactic))) {
          item.eligible = false
          item.reason = parsed.ok
            ? 'Writer repeated a previous tactic.'
            : 'Invalid writer response.'
          continue
        }
        item.previous = parsed.tactic
        item.seen.push(sha(item.previous))
        const result = await checkProof(item.id, item.previous, show, worker)
        if (result.ok) {
          item.verified = result.verified
          item.reason = 'Writer proof verified twice.'
          item.eligible = false
        } else {
          item.diagnostic = result.diagnostic
          item.eligible = !!result.diagnostic
          item.reason = result.reason ?? result.diagnostic?.message ?? 'No actionable feedback.'
        }
      }
    } catch {
      end(
        left() <= 0 ? 'exhausted' : 'blocked',
        left() <= 0 ? noTime : 'Verification or accounting interrupted. No automatic retry.',
      )
    } finally {
      this.active = undefined
      this.record(job)
    }
  }
}
export type SearchReport = ReturnType<Searches['read']>
