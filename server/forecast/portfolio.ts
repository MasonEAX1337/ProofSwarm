// This module chooses one next action. It never dispatches work or grants a fresh allowance.
import { z } from 'zod'
import { sha } from '../../verifier/official/pins.ts'
import { limits, type Limits } from './policy.ts'

const label = z.string().min(1)
const count = z.int().nonnegative()
const amount = z.number().nonnegative()
const balance = z.object({ calls: count, seconds: amount, tokens: count }).strict()
const estimate = z
  .object({ calls: amount, seconds: amount, tokens: amount })
  .strict()
  .refine((c) => c.calls > 0 || c.seconds > 0 || c.tokens > 0, 'Zero cost denominator')
export const queueItem = z
  .object({
    id: label,
    cohort: label,
    priority: amount,
    reserve: limits,
    cost: estimate.nullable(),
    probability: z.number().min(0).max(1).nullable(),
    eligible: z.boolean(),
    deferred: z.boolean().optional(),
  })
  .strict()
const configuration = z.object({
  seed: label,
  policy: z.enum(['writer', 'cost', 'candidate']),
  remaining: balance,
  quotas: z.record(label, count).optional(),
  exploration: balance.optional(),
})
export type QueueItem = z.infer<typeof queueItem>
export type QueueOptions = z.infer<typeof configuration>

const zero = { calls: 0, seconds: 0, tokens: 0 }
function fits(limit: Limits, c: Limits) {
  return c.calls <= limit.calls && c.tokens <= limit.tokens && c.seconds <= limit.seconds
}
export function explorationAllowance(initial: Limits) {
  const { calls, seconds, tokens } = limits.parse(initial)
  return {
    calls: Math.floor(calls / 10),
    seconds: Math.floor(seconds / 10),
    tokens: Math.floor(tokens / 10),
  }
}

function fraction(cost: Limits, available: Limits) {
  return Math.max(
    cost.calls / available.calls,
    cost.seconds / available.seconds,
    available.tokens ? cost.tokens / available.tokens : cost.tokens ? Infinity : 0,
  )
}

// Quotas are outstanding protected slots, not weights. The caller decrements them, and
// charges the chosen audit to both balances, before asking again. No implicit exploration.
export function rankQueue(items: QueueItem[], options: QueueOptions) {
  const { seed, policy, remaining, quotas = {}, exploration = zero } = configuration.parse(options)
  const rows = queueItem.array().parse(items)
  if (new Set(rows.map((r) => r.id)).size !== rows.length) throw Error('Duplicate queue target')
  const protectedCohorts = new Set(
    Object.entries(quotas)
      .filter(([, n]) => n > 0)
      .map(([k]) => k),
  )
  const contenders = rows.map((item) => {
    const block = !item.eligible
      ? 'blocked'
      : !fits(remaining, item.reserve)
        ? 'insufficient_reserve'
        : protectedCohorts.size && !protectedCohorts.has(item.cohort)
          ? 'quota_reserved'
          : null
    const auditable =
      !block && (item.deferred || item.probability === null) && fits(exploration, item.reserve)
    return { item, block, auditable, tie: sha(JSON.stringify([seed, 'writer', item.id])) }
  })
  const pool = contenders
    .filter((r) => r.auditable)
    .map((r) => r.item.id)
    .sort()
  // Reproducible uniform draw conditional on this sorted pool, independent of writer tie breaks.
  const draw = sha(JSON.stringify([seed, 'audit', pool]))
  const audit = pool[Math.floor((parseInt(draw.slice(0, 13), 16) / 2 ** 52) * pool.length)]
  const fallback =
    policy !== 'writer' &&
    contenders.some(
      ({ item, block }) =>
        !block &&
        !item.deferred &&
        (!item.cost || (policy === 'candidate' && item.probability === null)),
    )
  const ranked = contenders.map(({ item, block, auditable, tie }) => {
    const exploration = item.id === audit
    const reason =
      block ??
      (exploration
        ? 'exploration'
        : item.deferred
          ? 'deferred'
          : fallback
            ? 'seeded_fallback'
            : policy === 'writer'
              ? 'seeded_writer'
              : policy === 'cost'
                ? 'expected_cost'
                : 'expected_yield')
    const eligible = !block && (!item.deferred || exploration)
    let score: number | null = null
    if (eligible && !exploration && !fallback && policy !== 'writer') {
      const divisor = fraction(item.cost!, remaining)
      const value = policy === 'cost' ? 1 : item.probability!
      score = (item.priority * value) / divisor
      if (!(divisor > 0) || !Number.isFinite(score)) throw Error('Invalid ranking cost')
    }
    return {
      item: {
        ...item,
        eligible,
        reason,
        score,
        exploration,
        selectionProbability: auditable ? 1 / pool.length : 0,
      },
      tie,
    }
  })
  ranked.sort(
    (a, b) =>
      Number(b.item.exploration) - Number(a.item.exploration) ||
      Number(b.item.eligible) - Number(a.item.eligible) ||
      (b.item.score ?? 0) - (a.item.score ?? 0) ||
      a.tie.localeCompare(b.tie),
  )
  if (audit === undefined && ranked[0]?.item.eligible) ranked[0].item.selectionProbability = 1
  return ranked.map((r) => r.item)
}

const observation = z
  .object({ id: label, solved: z.boolean().nullable(), spent: balance, compatible: z.boolean() })
  .strict()
export type QueueObservation = z.infer<typeof observation>
function adjust(a: Limits, b: Limits, sign: number) {
  return {
    calls: a.calls + sign * b.calls,
    seconds: a.seconds + sign * b.seconds,
    tokens: a.tokens + sign * b.tokens,
  }
}

// An observation must include the same solver, state, continuation policy and boundary.
// Never splice a later receipt onto a reordered or counterfactual prefix.
export function compareQueues(
  items: QueueItem[],
  options: Omit<QueueOptions, 'policy'>,
  observed: QueueObservation[] = [],
) {
  const evidence = observation.array().parse(observed)
  function replay(policy: QueueOptions['policy']) {
    const config = { ...options, policy }
    const ranking = rankQueue(items, config)
    let rest = items,
      remaining = options.remaining,
      exploration = options.exploration ?? zero
    const quotas = { ...options.quotas }
    let spent = zero,
      explorationSpent = zero,
      verifiedPrefix = 0
    const trace: {
      id: string
      selectionProbability: number
      rejected: string[]
      exploration: boolean
      solved: boolean | null
      spent: Limits
    }[] = []
    let reason = 'observed_prefix'
    while (rest.length) {
      const ranked = rankQueue(rest, { ...config, remaining, exploration, quotas })
      const next = ranked[0]
      if (!next.eligible) break
      const fact = evidence[trace.length]
      if (!fact) {
        reason = 'unobserved'
        break
      }
      if (fact.id !== next.id) {
        reason = 'order_changed'
        break
      }
      if (!fact.compatible) {
        reason = 'incompatible'
        break
      }
      const { id, selectionProbability, exploration: audit } = next
      const overrun = !fits(remaining, fact.spent) || (audit && !fits(exploration, fact.spent))
      spent = adjust(spent, fact.spent, 1)
      remaining = adjust(remaining, fact.spent, -1)
      if (audit) {
        explorationSpent = adjust(explorationSpent, fact.spent, 1)
        exploration = adjust(exploration, fact.spent, -1)
      }
      trace.push({
        id,
        selectionProbability,
        exploration: audit,
        solved: overrun ? null : fact.solved,
        spent: fact.spent,
        rejected: ranked
          .slice(1)
          .filter((r) => r.selectionProbability > 0)
          .map((r) => r.id),
      })
      if (overrun) {
        reason = 'overrun'
        break
      }
      if (fact.solved === null) {
        reason = 'incomplete'
        break
      }
      verifiedPrefix += Number(fact.solved)
      if (quotas[next.cohort] > 0) quotas[next.cohort]--
      rest = rest.filter((r) => r.id !== next.id)
    }
    return {
      ranking,
      trace,
      reason,
      spent,
      explorationSpent,
      verifiedPrefix,
      verified: reason === 'observed_prefix' ? verifiedPrefix : null,
      auditBlindSpot: !trace.some((r) => r.exploration),
    }
  }
  return {
    descriptive: true as const,
    caution:
      'Only compatible observed prefixes are scored. A changed order needs a prospective matched G4 comparison.',
    writer: replay('writer'),
    cost: replay('cost'),
    candidate: replay('candidate'),
  }
}
