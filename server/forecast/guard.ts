import { execFileSync } from 'node:child_process'
import { cpus, totalmem } from 'node:os'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { usesCodex, type Run } from '../../shared.ts'
import { sha } from '../../verifier/official/pins.ts'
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
  const staticContext = {
    version: 1,
    protocol: 'forecast-1',
    engine: r.engine,
    policy: r.policy,
    agents: r.agents,
    model: r.model,
    prompt: sha(readFileSync(new URL('../../skills/proof-generation.md', import.meta.url))),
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
export type Notice = {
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
  constructor(run: Run, ledger: BudgetLedger) {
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
    const r = this.run
    const { campaign, mode, caps, runCaps, slot, context } = this.settings
    const remaining = this.ledger.available(campaign, r.id, caps, runCaps)
    const assessment = assessTarget(r.target, { calls: remaining.calls })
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
    const decision = choose({ remaining, slot, mode, auxiliary, width, feedback })
    const at = feedback.length
    const forecast = forecastAt(
      r.target,
      this.settings,
      feedback,
      runCaps.seconds - remaining.seconds,
      runCaps.tokens - remaining.tokens,
    )
    const notice: Notice = { at, decision, remaining, forecast }
    r.forecast = notice
    const input = { ...notice, assessment, context, detail, visible: sha(JSON.stringify(feedback)) }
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
