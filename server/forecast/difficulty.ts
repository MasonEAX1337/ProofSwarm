// An ordinal estimate of the writer's mathematical progress. No learned
// probabilities, task IDs, costs or later outcomes are inputs to this rule.
import { z } from 'zod'
import { stoppingGate, type StopCase } from './models.ts'

export const route = z.enum(['complete', 'partial', 'none'])
export type Route = z.infer<typeof route>
const rejected = z
  .object({ status: z.literal('rejected'), route, lines: z.int().min(1).max(100) })
  .strict()
export type Rejection = z.infer<typeof rejected>
export const shortLimit = 20
export function difficulty(first: Rejection, second: Rejection) {
  const a = rejected.parse(first),
    b = rejected.parse(second)
  return {
    mode: 'shadow' as const,
    action: 'review' as const,
    probability: null,
    wouldDefer: a.route !== 'complete' && b.route !== 'complete',
    short: a.lines <= shortLimit,
  }
}

// Require a real mathematical verdict on every would-be skip. A timeout,
// invalid response or other censoring is never evidence of safe deferral.
export function reviewStops(cases: StopCase[]) {
  if (new Set(cases.map((c) => c.family)).size !== cases.length)
    throw Error('Count one independent family once')
  const evidence = stoppingGate(cases)
  const measured = cases.filter((c) => c.stopped && c.solved !== null)
  return {
    ...evidence,
    observedStops: measured.length,
    risk: measured.length ? evidence.missed / measured.length : null,
    enabled: false as const,
  }
}

// A queue can test prioritization without sacrificing any repair opportunity.
// The caller must supply only the first checked rejection from each family.
const opportunity = z
  .object({
    family: z.string().trim().min(1).max(160),
    status: z.literal('rejected'),
    route,
  })
  .strict()
export function repairPriority(input: unknown) {
  const offers = z.array(opportunity).parse(input)
  const original = offers.map((x) => x.family)
  if (new Set(original).size !== offers.length) throw Error('Duplicate repair family')
  const proposed = [
    ...offers.filter((x) => x.route === 'complete'),
    ...offers.filter((x) => x.route !== 'complete'),
  ].map((x) => x.family)
  return { mode: 'shadow' as const, enabled: false as const, probability: null, original, proposed }
}
