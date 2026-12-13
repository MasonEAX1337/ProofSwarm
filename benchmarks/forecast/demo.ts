import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { choose, type Feedback } from '../../server/forecast/policy.ts'
import { assessTarget } from '../../server/forecast/targets.ts'
import type { ForecastRow } from '../../server/forecast/models.ts'
import { sha } from '../../verifier/official/pins.ts'
import { replayTraces, type Trace } from './shadow.ts'

const target = {
  id: 'fixture.direct',
  field: 'engineering',
  name: 'Synthetic declaration',
  goal: 'theorem direct (n : ℕ) : n + 0 = n',
}
const caps = { calls: 3, seconds: 180, tokens: 45000 }
const slot = { calls: 1, seconds: 30, tokens: 15000 }
export function demonstration() {
  let clock = 0
  const ledger = new BudgetLedger(':memory:', () => clock)
  const assessment = assessTarget(target, { hits: 0, calls: caps.calls })
  try {
    const runs = ['verified', 'exhausted', 'fault', 'stopped'].map((scenario) => {
      const history: Feedback[] = []
      let status = ''
      while (history.length < caps.calls) {
        const balance = ledger.available(scenario, scenario, caps, caps)
        const decision = choose({
          mode: 'guarded',
          remaining: balance,
          slot,
          feedback: history,
          auxiliary: false,
          width: 1,
        })
        if (decision.actual === 'stop') {
          ledger.record(scenario, scenario, { decision })
          status = 'stopped'
          break
        }
        const ticket = ledger.reserve({
          campaign: scenario,
          run: scenario,
          caps,
          runCaps: caps,
          at: history.length,
          scope: 'simulation',
          width: 1,
          perCallTokens: slot.tokens,
          minSeconds: slot.seconds,
          context: { decision, assessment, history },
        })
        const success = scenario === 'verified'
        const fault = scenario === 'fault'
        const feedback = {
          key: 'goal',
          success,
          diagnostic: success
            ? 'fixture check'
            : fault
              ? 'simulated provider failure'
              : 'unsolved goals',
          script: scenario === 'stopped' ? 'simp' : 'attempt ' + history.length,
        }
        clock += 10000
        history.push(feedback)
        const receipt = ledger.settle(ticket, [{ tokens: fault ? null : 5000, evidence: feedback }])
        if (success || fault) {
          status = success ? 'verified' : 'fault'
          ledger.record(scenario, scenario, { status, reason: receipt.reason })
          break
        }
      }
      const timeline = ledger.events(scenario)
      return {
        status: status || 'exhausted',
        calls: history.length,
        receipt: timeline.at(-1)?.digest,
        timeline,
      }
    })
    return { synthetic: true, providerCalls: 0, assessment, runs }
  } finally {
    ledger.close()
  }
}
export function syntheticRows(): ForecastRow[] {
  return Array.from({ length: 160 }, (_, i) => ({
    id: 'demo-' + i,
    family: 'group-' + i,
    scope: 'fixture-only',
    cohort: 'synthetic',
    horizon: 3,
    boundary: 0,
    features: [i % 2 === 0 ? 1 : -1],
    difficulty: i % 10,
    calls: 3,
    seconds: 30 + (i % 5),
    tokens: 4000 + (i % 4) * 100,
    split: i < 80 ? ('development' as const) : ('holdout' as const),
    solved: (i % 2 === 0) !== (i % 21 === 0),
  }))
}
export function simulatedStops() {
  const traces: Trace[] = [false, true].map((verified, i) => ({
    family: 'sim' + i,
    id: 's' + i,
    scope: 'fixture',
    cohort: 'fixture',
    observed: true,
    verified,
    tokens: 15000,
    wallSeconds: 30,
    calls: 3,
    events: [1, 2, 3].map((index) => ({
      index,
      wave: index,
      role: 'goal' as const,
      outcome: 'rejected' as const,
      checked: true,
      started: 10000 * (index - 1),
      ended: index * 10000,
      script: sha('simp'),
      diagnostic: sha('repeat'),
      tokens: 5000,
      cached: 0,
      output: 100,
      modelMs: 5000,
      checkerMs: 5000,
    })),
    boundaries: [1, 2, 3].map((calls) => ({
      calls,
      tokens: calls * 5000,
      seconds: calls * 10,
      helpers: 0,
      finalChecks: calls,
      verified: calls === 3 && verified,
      digest: sha(String(calls)),
    })),
  }))
  return replayTraces(traces)[0]
}
export const sampleQuery = {
  scope: 'fixture-only',
  cohort: 'synthetic',
  horizon: 3,
  boundary: 0,
  features: [1],
  difficulty: null,
}
