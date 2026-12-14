import { guideAttempt } from '../attempt.ts'
import { execFileSync } from 'node:child_process'
import { cpus, totalmem } from 'node:os'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { usesCodex, type Run } from '../../shared.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import type { BudgetLedger } from './ledger.ts'
import { choose, type Feedback, type Limits, type Decision } from './policy.ts'
import { forecastAt } from './profile.ts'
import { assessTarget } from './targets.ts'

export const guardInput = z
  .object({
    mode: z.enum(['baseline', 'guarded', 'shadow']).default('shadow'),
    tokenLimit: z.number().int().positive().max(10000000).default(250000),
    reserveTokens: z.number().int().positive().max(1000000).default(20000),
    reserveSeconds: z.number().positive().max(600).optional(),
    strictTokens: z.boolean().default(false),
  })
  .strict()

let revision: string
// Collection is opt-in. The ordinary dashboard, demos and inventory do not
// need an installed CLI, a running daemon or an assumed reasoning effort.
export function collectionScope(model: string, effort: string, worker: unknown) {
  return {
    model: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9.-]+$/)
      .parse(model),
    effort: z.enum(['low', 'medium', 'high']).parse(effort),
    worker: z
      .object({
        cli: z.string().min(1),
        image: z.string().regex(/^sha256:[a-f0-9]{64}$/),
      })
      .strict()
      .parse(worker),
  }
}
function collect(r: Run, extra: Record<string, unknown>) {
  const effort = process.env.PROOFSWARM_FORECAST_EFFORT
  if (!effort || !r.target.official || r.engine !== 'proof' || extra.arm) return null
  const read = (cmd: string, args: string[]) =>
    execFileSync(cmd, args, {
      timeout: 4000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  return collectionScope(r.model, effort, {
    cli: read('codex', ['--version']),
    image: read('docker', ['image', 'inspect', 'proofswarm-mathlib:4.33.1', '--format', '{{.Id}}']),
  })
}
function machine() {
  if (!revision) {
    try {
      revision = execFileSync('git', ['rev-parse', 'HEAD'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim()
    } catch {
      revision = 'unversioned'
    }
  }
  return {
    revision,
    arch: process.arch,
    platform: process.platform,
    cpu: cpus()[0]?.model,
    memory: totalmem(),
    node: process.version,
  }
}
export function control(
  r: Run,
  settings: unknown = {},
  campaign = r.id,
  caps?: Limits,
  extra: Record<string, unknown> = {},
) {
  const opts = guardInput.parse(settings)
  const collection = collect(r, extra)
  const metered = usesCodex(r.engine)
  if (opts.strictTokens && metered) throw Error('Strict tokens unavailable with post-call metering')
  const runCaps = {
    calls: r.budget,
    seconds: r.minutes * 60,
    tokens: metered ? opts.tokenLimit : 0,
  }
  const slot = {
    calls: 1,
    seconds: opts.reserveSeconds ?? (metered ? 45 : 2),
    tokens: metered ? opts.reserveTokens : 0,
  }
  const basePrompt = readFileSync(
    new URL(
      r.engine === 'codex' ? '../../skills/proof-search.md' : '../../skills/proof-generation.md',
      import.meta.url,
    ),
    'utf8',
  )
  const staticContext = {
    version: 1,
    protocol: 'forecast-1',
    engine: r.engine,
    policy: r.policy,
    agents: r.agents,
    model: r.model,
    collection,
    effort: collection?.effort ?? extra.effort ?? 'cli-default',
    checker: r.target.official ? versions : 'lean-4.19.0',
    worker: r.target.official
      ? 'proofswarm-mathlib:4.33.1'
      : r.engine === 'local' || r.engine === 'codex'
        ? 'local-lean'
        : 'isolated-std',
    scoring: sha(readFileSync(new URL('./models.ts', import.meta.url))),
    prompt: sha(
      r.engine === 'proof' && !extra.arm ? guideAttempt(basePrompt, r.target.goal) : basePrompt,
    ),
    target: sha(JSON.stringify(r.target)),
    extra,
    runCaps,
    slot,
  }
  return {
    campaign,
    profile: process.env.PROOFSWARM_FORECAST_PROFILE ?? null,
    mode: opts.mode,
    caps: caps ?? runCaps,
    runCaps,
    slot,
    context: { ...staticContext, environment: machine() },
  }
}
export type Control = ReturnType<typeof control>
export function launchAssessment(r: Run, c: Control, worker: boolean) {
  const width = Math.min(r.agents, r.budget)
  return assessTarget(r.target, {
    engineeringReference: true,
    worker,
    calls: r.budget,
    reserveFits: [c.caps, c.runCaps].every(
      (x) => x.calls >= width && x.seconds >= c.slot.seconds && x.tokens >= width * c.slot.tokens,
    ),
  })
}
type Offer = {
  problem: string
  priority: number
  interval: [number, number] | null
  cost: Limits | null
}
function offer(run: Run, f: ReturnType<typeof forecastAt>): Offer {
  const { seconds, tokens, calls } = f.costs
  const cost =
    seconds.p90 !== null && tokens.p90 !== null && calls.p90 !== null
      ? { seconds: seconds.p90, tokens: tokens.p90, calls: calls.p90 }
      : null
  return { problem: run.problem, priority: run.queue?.priority ?? 1, interval: f.interval95, cost }
}
// Compare the upper bound for continuing with lower bounds for switching.
// Charge at least one second for dispatch. A suggestion can never change the
// writer's actions until the separate prospective comparison has passed.
export function marginalChoice(
  current: Offer,
  others: Offer[],
  remaining: Limits,
  switchSeconds = 1,
) {
  if (!current.cost || !current.interval) return
  const cost = current.cost
  const score = (value: number, c: Limits) => {
    const fraction = Math.max(
      c.calls / remaining.calls,
      c.seconds / remaining.seconds,
      remaining.tokens ? c.tokens / remaining.tokens : c.tokens ? Infinity : 0,
    )
    return fraction > 0 && fraction <= 1 ? value / fraction : 0
  }
  const gain = current.priority * current.interval[1]
  const candidates = others.flatMap((o) => {
    if (!o.interval || !o.cost || o.problem === current.problem) return []
    const alternativeCost = { ...o.cost, seconds: o.cost.seconds + switchSeconds }
    const alternativeGain = o.interval[0] * o.priority
    return [
      {
        target: o.problem,
        validated: true,
        cost,
        gain,
        alternativeCost,
        alternativeGain,
        score: score(alternativeGain, alternativeCost),
      },
    ]
  })
  return candidates.filter((o) => o.score > score(gain, cost)).sort((a, b) => b.score - a.score)[0]
}
export type Notice = {
  alternative?: string
  at: number
  decision: Decision
  remaining: Limits
  receipt?: string
  problem?: string
  forecast?: ReturnType<typeof forecastAt>
}
export class Guard {
  run: Run
  ledger: BudgetLedger
  settings: Control
  ticket?: ReturnType<BudgetLedger['reserve']>
  until = Infinity
  alternatives: Run[]
  constructor(run: Run, ledger: BudgetLedger, alternatives: Run[] = []) {
    this.alternatives = alternatives
    if (!run.control) throw Error('Missing guard settings')
    this.run = run
    this.ledger = ledger
    this.settings = run.control
  }
  plan(
    feedback: Feedback[],
    width: number,
    auxiliary: boolean,
    detail: Record<string, unknown> = {},
  ) {
    const started = performance.now()
    const r = this.run
    const { campaign, mode, caps, runCaps, slot, context } = this.settings
    const remaining = this.ledger.available(campaign, r.id, caps, runCaps)
    const assessment = assessTarget(r.target, {
      calls: remaining.calls,
      engineeringReference: true,
    })
    const current = control(
      r,
      {
        reserveSeconds: slot.seconds,
        reserveTokens: slot.tokens || 1,
        tokenLimit: runCaps.tokens || 1,
      },
      campaign,
      caps,
      context.extra,
    )
    if (JSON.stringify(context) !== JSON.stringify(current.context)) {
      this.ledger.record(campaign, r.id, { reason: 'context_changed', at: feedback.length })
      throw Error('Solver, hardware, target or budget changed. Start a fresh campaign.')
    }
    const at = feedback.length
    const screened = performance.now()
    const forecast = forecastAt(
      r.target,
      this.settings,
      feedback,
      runCaps.seconds - remaining.seconds,
      runCaps.tokens - remaining.tokens,
    )
    const assessed = performance.now()
    const offers = this.alternatives.flatMap((other) => {
      if (
        !other.control ||
        other.attempts.length ||
        other.status === 'Stopped' ||
        other.control.campaign !== campaign
      )
        return []
      return [offer(other, forecastAt(other.target, other.control, [], 0, 0))]
    })
    const marginal =
      mode === 'shadow' && offers.length
        ? marginalChoice(offer(r, forecast), offers, remaining)
        : undefined
    const decision = choose({ remaining, slot, mode, auxiliary, width, feedback, marginal })
    const decided = performance.now()
    const notice: Notice = { at, decision, remaining, forecast, alternative: marginal?.target }
    r.forecast = notice
    const input = {
      ...notice,
      // Timing is evidence about this invocation, never an input to the score or its scope.
      timing: {
        preflightMs: screened - started,
        forecastMs: assessed - screened,
        alternativesMs: decided - assessed,
        totalDecisionMs: decided - started,
      },
      marginal,
      assessment,
      context,
      detail,
      visible: sha(JSON.stringify(feedback)),
    }
    if (['defer', 'stop', 'complete'].includes(decision.actual)) {
      notice.receipt = this.ledger.record(campaign, r.id, input)
      return decision
    }
    this.ticket = this.ledger.reserve({
      campaign,
      run: r.id,
      at,
      caps,
      runCaps,
      scope: sha(JSON.stringify(context)),
      perCallTokens: slot.tokens,
      minSeconds: slot.seconds,
      width,
      context: input,
    })
    this.until =
      this.ticket.deadline -
      500 -
      (auxiliary && decision.actual !== 'switch' ? slot.seconds * 1000 : 0)
    notice.receipt = this.ticket.digest
    return decision
  }
  settle(
    charges: { tokens: number | null; evidence?: Record<string, unknown> }[],
    solved: boolean,
  ) {
    if (!this.ticket) throw Error('Missing reservation')
    const receipt = this.ledger.settle(this.ticket, charges)
    this.ticket = undefined
    const notice = this.run.forecast!
    notice.receipt = receipt.digest
    this.until = Infinity
    notice.remaining = this.ledger.available(
      this.settings.campaign,
      this.run.id,
      this.settings.caps,
      this.settings.runCaps,
    )
    if (receipt.reason) notice.problem = receipt.reason
    if (solved || receipt.reason) {
      const action = solved ? 'complete' : 'stop'
      notice.decision = {
        mode: this.settings.mode,
        recommended: action,
        actual: action,
        reason: receipt.reason ?? 'final_verified',
      }
      this.ledger.record(this.settings.campaign, this.run.id, {
        ...notice,
        withinBudget: !receipt.reason,
      })
    }
    return receipt
  }
}
