// Offline only. No subcommand here starts a provider or Lean worker.
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { z } from 'zod'
import { inventory } from './history.ts'
import { demonstration, sampleQuery, simulatedStops, syntheticRows } from './demo.ts'
import { replayTraces } from './shadow.ts'
import { assessForecast, budgetForFloor, reportForecasts } from '../../server/forecast/models.ts'
import { compareQueues } from '../../server/forecast/portfolio.ts'
import { reviewDemo } from '../../server/forecast/review.ts'
import { catalogue } from './preflight.ts'
import { createRun } from '../../server/runner.ts'
import { control } from '../../server/forecast/guard.ts'
import { forecastAt, previewCurve } from '../../server/forecast/profile.ts'
import { sha } from '../../verifier/official/pins.ts'

const command = z.enum(['demo', 'inventory', 'assess', 'shadow', 'backtest', 'report'])
export function runOffline(args: string[]) {
  const cmd = command.parse(args[0])
  if (cmd === 'assess' && args[1] === '--target' && args.length >= 3 && args.length <= 5) {
    const budget = z.coerce
      .number()
      .int()
      .min(1)
      .max(30)
      .parse(args[3] ?? 3)
    const floor = z.coerce
      .number()
      .min(0)
      .max(1)
      .parse(args[4] ?? 0.5)
    const result = catalogue(args[2], budget)
    const r = createRun({
      problem: args[2],
      minutes: 5,
      agents: 1,
      policy: 'single',
      budget,
      engine: 'proof',
    })
    return {
      synthetic: false,
      assessment: result.rows[0],
      curve: previewCurve(r.target, control(r), floor),
      forecast: forecastAt(r.target, control(r), [], 0, 0),
    }
  }
  const synthetic = args.length === 1 || (args.length === 2 && args[1] === '--fixture')
  if (
    !synthetic &&
    (args.length !== 3 || args[1] !== '--data' || !args[2] || !statSync(args[2]).isDirectory())
  )
    throw Error('Expected --fixture or --data <local directory>')
  if (cmd === 'demo') {
    if (!synthetic) throw Error('demo only accepts --fixture')
    return demonstration()
  }
  const history = synthetic ? null : inventory(resolve(args[2]))
  const rows = history?.rows ?? syntheticRows()
  const source = {
    synthetic,
    providerCalls: 0,
    digest: history?.digest ?? sha(JSON.stringify(rows)),
  }
  if (cmd === 'inventory') return history ? { ...history, ...source } : { ...source, rows }
  // A historical group describes an old policy and environment. It cannot
  // silently supply a current operational forecast.
  const query = synthetic
    ? sampleQuery
    : { ...sampleQuery, scope: 'unavailable', cohort: 'unassigned' }
  const assessment = assessForecast(rows, query)
  if (cmd === 'assess') return { ...source, assessment, floor: budgetForFloor([assessment], 0.5) }
  const reports = reportForecasts(rows)
  if (cmd === 'backtest') return { ...source, reports }
  const traces = history
    ? replayTraces(history.ledger.filter((r) => r.eligible))
    : [simulatedStops()]
  const stopping = synthetic ? traces[0] : traces.map(({ cases, ...summary }) => summary)
  if (cmd === 'shadow') return { ...source, stopping, traces }
  const baseline = history?.totals
  const risk = traces.reduce(
    (s, t) => ({
      lost: s.lost + t.missed,
      changed: s.changed + t.changed,
      calls: s.calls + t.savedCalls,
    }),
    { lost: 0, changed: 0, calls: 0 },
  )
  const queues = synthetic
    ? compareQueues(
        [0, 1, 2].map((i) => ({
          id: 'case-' + i,
          cohort: 'synthetic',
          priority: 1,
          eligible: true,
          probability: i / 4,
          cost: { seconds: 10 + i, tokens: 2000, calls: 1 },
          reserve: { seconds: 20, tokens: 4000, calls: 1 },
        })),
        { seed: 'fixture', remaining: { seconds: 40, calls: 2, tokens: 8000 } },
      )
    : null
  return {
    ...source,
    totals: baseline,
    sources: history?.sources,
    reasons: history?.reasons ?? [],
    assessment,
    gates: {
      integrity: baseline?.invalid
        ? 'failed'
        : baseline?.eligible
          ? 'reconciled_with_exclusions'
          : synthetic
            ? 'fixture'
            : 'untested',
      cost: reports.map((r) => ({
        scope: r.scope,
        cohort: r.cohort,
        boundary: r.boundary,
        horizon: r.horizon,
        seconds: r.costs.seconds.gate,
        tokens: r.costs.tokens.gate,
        calls: r.costs.calls.gate,
      })),
      probability: reports.map((r) => r.probability.gate),
      stopping,
      portfolio: 'untested',
    },
    reports,
    risk,
    queues,
    review: synthetic ? reviewDemo() : null,
    disposition: 'Keep the capped writer. Predictions require independent, scope-matched evidence.',
    limitation: synthetic
      ? 'Synthetic behavior only'
      : 'Historical development evidence only. New orders and unseen continuations have no observed outcomes.',
  }
}
if (import.meta.main) {
  try {
    console.log(JSON.stringify(runOffline(process.argv.slice(2)), null, 2))
  } catch (e) {
    console.error(JSON.stringify({ error: e instanceof Error ? e.message : 'Invalid request' }))
    process.exitCode = 1
  }
}
