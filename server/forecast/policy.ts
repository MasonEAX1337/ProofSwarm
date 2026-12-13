import { z } from 'zod'
export const limits = z
  .object({
    calls: z.number().int().positive(),
    seconds: z.number().positive(),
    tokens: z.number().int().nonnegative(),
  })
  .strict()
export type Limits = z.infer<typeof limits>
export type Feedback = { script: string; diagnostic: string; key: string; success: boolean }
export type Mode = 'shadow' | 'guarded' | 'baseline'
export type Action = 'probe' | 'continue' | 'switch' | 'stop' | 'defer' | 'complete'
export type Decision = { actual: Action; recommended: Action; reason: string; mode: Mode }
// The checker challenge changes on every invocation. Strip it only from
// comparison features, never from a receipt submitted for validation.
export const normalizedDiagnostic = (log: string) =>
  log
    .replace(/OMA_AUDIT_[a-f0-9]{32}/g, 'OMA_AUDIT')
    .replace(/OMASubmission_\d+\.lean/g, 'OMASubmission.lean')
    .replace(/\d+:\d+:/g, '')
    .trim()
    .replace(/\s+/g, ' ')
const signature = (x: Feedback) =>
  JSON.stringify([x.key, x.script.trim().replace(/\s+/g, ' '), normalizedDiagnostic(x.diagnostic)])
export function choose(input: {
  remaining: Limits
  slot: Limits
  mode: Mode
  auxiliary: boolean
  width: number
  feedback: Feedback[]
  solved?: boolean
  checked?: boolean
  viableSwitch?: boolean
  marginal?: {
    validated: boolean
    gain: number
    cost: Limits
    alternativeGain: number
    alternativeCost: Limits
  }
}): Decision {
  const { mode, feedback, remaining: r, slot: c, width: w, auxiliary } = input
  const result = (recommended: Action, reason: string, mandatory = false): Decision => ({
    recommended,
    mode,
    reason,
    actual: mandatory || mode === 'guarded' ? recommended : 'continue',
  })
  if (input.solved) return result('complete', 'final_verified', true)
  if (input.checked === false) return result('stop', 'checker_integrity', true)
  if (w < 1 || w > r.calls || w * c.tokens > r.tokens || c.seconds > r.seconds)
    return result('defer', 'insufficient_reserve', true)
  // Concurrent checks share elapsed time. A separate synthesis needs another complete slot.
  if (auxiliary && (w + 1 > r.calls || (w + 1) * c.tokens > r.tokens || 2 * c.seconds > r.seconds))
    return result('switch', 'protect_final', true)
  const recent = feedback.slice(-2)
  if (
    recent.length === 2 &&
    recent.every((x) => !x.success) &&
    signature(recent[0]) === signature(recent[1])
  )
    return result(input.viableSwitch ? 'switch' : 'stop', 'unchanged_failures')
  const m = input.marginal
  if (m?.validated) {
    const score = (gain: number, cost: Limits) => {
      const fraction = Math.max(
        cost.calls / r.calls,
        cost.seconds / r.seconds,
        r.tokens ? cost.tokens / r.tokens : cost.tokens ? Infinity : 0,
      )
      return fraction > 0 && fraction <= 1 ? gain / fraction : 0
    }
    if (score(m.gain, m.cost) < score(m.alternativeGain, m.alternativeCost))
      return result('switch', 'higher_marginal_yield')
  }
  if (!feedback.length && !auxiliary) return result('probe', 'first_direct_attempt')
  return result('continue', 'fixed_budget')
}
