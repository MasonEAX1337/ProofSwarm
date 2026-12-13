import { group } from '../../server/forecast/statistics.ts'
import { stoppingGate, type StopCase } from '../../server/forecast/models.ts'
import { choose, type Feedback } from '../../server/forecast/policy.ts'
import type { HistoryRun } from './history.ts'

export type Trace = Pick<
  HistoryRun,
  | 'family'
  | 'id'
  | 'scope'
  | 'cohort'
  | 'observed'
  | 'verified'
  | 'tokens'
  | 'wallSeconds'
  | 'boundaries'
  | 'events'
  | 'calls'
>
// Replay only factual continuations. Switching branches, reordering or shrinking
// the initial budget requires new evidence. Settled waves are indivisible.
export function replayPrefix(r: Trace) {
  const feedback: Feedback[] = []
  const timeline = []
  let stop: Trace['boundaries'][number] | undefined
  for (const b of r.boundaries) {
    if (b.verified || b.calls >= r.calls) break
    for (const e of r.events.slice(feedback.length, b.calls)) {
      feedback.push({
        key: e.role,
        script: e.script ?? 'absent-' + e.index,
        diagnostic: e.diagnostic ?? 'absent-' + e.index,
        success: !!e.proof || e.outcome === 'helper',
      })
    }
    // Isolate the repeat rule. Never condition on actual future costs.
    const decision = choose({
      remaining: { calls: 1, seconds: 1, tokens: 0 },
      slot: { calls: 1, seconds: 1, tokens: 0 },
      width: 1,
      mode: 'shadow',
      auxiliary: false,
      feedback,
    })
    timeline.push({ after: b.calls, reason: decision.reason, recommended: decision.recommended })
    if (decision.recommended === 'stop') {
      stop = b
      break
    }
  }
  const valid = r.observed && r.tokens !== null && r.wallSeconds !== null
  const candidate: StopCase | null = valid
    ? {
        family: r.family,
        solved: r.verified,
        stopped: !!stop,
        seconds: r.wallSeconds!,
        tokens: r.tokens!,
        savedSeconds: stop ? r.wallSeconds! - stop.seconds : 0,
        savedTokens: stop ? r.tokens! - stop.tokens : 0,
      }
    : null
  return {
    id: r.id,
    timeline,
    eligible: valid,
    candidate,
    missed: !!stop && r.verified,
    savedCalls: stop && valid ? r.calls - stop.calls : 0,
  }
}
export function replayTraces(traces: Trace[]) {
  return [...group(traces, (r) => r.scope + '|' + r.cohort)].map(([scope, rows]) => {
    const cases = rows.map(replayPrefix)
    const result = stoppingGate(cases.flatMap((c) => (c.candidate ? [c.candidate] : [])))
    const excluded = cases.filter((c) => !c.eligible).length
    // A complete-case estimate cannot certify safety when a missing continuation
    // may contain a late win. Keep observed harms and descriptive savings.
    if (excluded) {
      result.upper95 = null
      if (result.gate === 'passed') result.gate = 'inconclusive'
      const lost = cases.filter((c) => !c.eligible && c.missed).length
      if (lost) {
        result.missed += lost
        result.gate = 'failed'
      }
    }
    return {
      scope,
      excluded,
      ...result,
      savedCalls: cases.reduce((n, c) => n + c.savedCalls, 0),
      cases,
    }
  })
}
