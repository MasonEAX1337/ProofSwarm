import { z } from 'zod'
import { createRun } from '../runner.ts'
import type { Run } from '../../shared.ts'
import { control } from './guard.ts'
import { rankQueue, type QueueItem } from './portfolio.ts'
import { forecastAt } from './profile.ts'
import { features } from './targets.ts'
import type { BudgetLedger } from './ledger.ts'

const assignment = z
  .object({
    ids: z.array(z.string().min(1)).min(1).max(50),
    seed: z.string().min(1).max(80),
    engine: z.enum(['local', 'repair', 'proof']),
    live: z.boolean().default(false),
    calls: z.int().positive().max(500),
    minutes: z.int().positive().max(120),
    budget: z.int().positive().max(30),
    tokenLimit: z.int().positive().max(10000000).default(250000),
    priorities: z.record(z.string(), z.number().positive()).default({}),
    quotas: z.record(z.string(), z.int().nonnegative()).default({}),
  })
  .strict()

export function buildQueue(input: unknown, campaign: string) {
  const settings = assignment.parse(input)
  const { ids, engine, minutes, budget, calls, tokenLimit, seed, priorities, quotas } = settings
  if ((engine === 'proof') !== settings.live)
    throw Error('Live proof generation requires an explicit live assignment')
  const caps = { calls, seconds: minutes * 60, tokens: engine === 'proof' ? tokenLimit : 0 }
  const statements = new Set<string>()
  return ids.map((problem) => {
    const r = createRun({ problem, engine, policy: 'single', agents: 1, budget, minutes }, campaign)
    if (r.target.official?.reference) throw Error('Reference target in portfolio')
    const hash = features(r.target).statementHash
    if (statements.has(hash)) throw Error('Repeated target')
    statements.add(hash)
    r.control = control(r, { mode: 'shadow', tokenLimit }, campaign, caps)
    r.queue = { seed, priority: priorities[problem] ?? 1, quotas }
    return r
  })
}

export function queueOrder(pending: Run[], ledger: BudgetLedger, completed: Run[] = []) {
  const c = pending[0].control!
  const { seed, quotas } = pending[0].queue!
  const balance = ledger.available(c.campaign, 'campaign', c.caps, c.caps)
  const remaining = { ...balance, seconds: Math.max(0, balance.seconds) }
  const protectedSlots = { ...quotas }
  const cohort = (r: Run) => (r.target.official ? r.target.field : 'development')
  for (const r of completed)
    if (r.attempts.length && protectedSlots[cohort(r)]) protectedSlots[cohort(r)]--
  const items: QueueItem[] = pending.map((r) => {
    if (r.control?.campaign !== c.campaign || !r.queue) throw Error('Missing campaign identity')
    const f = forecastAt(r.target, r.control, [], 0, 0)
    const { calls, tokens, seconds } = f.costs
    const cost =
      calls.p50 && seconds.p50 && tokens.p50 !== null
        ? { calls: calls.p50, tokens: tokens.p50, seconds: seconds.p50 }
        : null
    return {
      id: r.problem,
      eligible: true,
      cohort: cohort(r),
      priority: r.queue.priority,
      probability: f.probability,
      cost,
      reserve: r.control.slot,
    }
  })
  function rank(policy: 'writer' | 'candidate') {
    return rankQueue(items, { seed, policy, remaining, quotas: protectedSlots }).map((row) => ({
      ...row,
      problem: row.id,
      id: pending.find((r) => r.problem === row.id)!.id,
    }))
  }
  return { seed, remaining, actual: rank('writer'), shadow: rank('candidate') }
}
