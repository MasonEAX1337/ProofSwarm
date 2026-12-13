// Offline, conditional on the frozen policy, environment, cohort and at-risk boundary.
// A scope pins the original budget and feature schema. Null costs denote unobserved dimensions.
import { z } from 'zod'
import {
  familyValues,
  group,
  logistic,
  mean,
  pairedInterval,
  quantile,
  rateInterval,
  seed,
  type Interval,
} from './statistics.ts'

const text = z.string().min(1)
const amount = z.number().nonnegative()
const count = z.int().nonnegative()
const querySchema = z.object({
  scope: text,
  cohort: text,
  horizon: z.int().positive(),
  boundary: count,
  features: z.array(z.number()),
  difficulty: z.number().nullable(),
  costStratum: text.optional(),
})
export const forecastRowSchema = querySchema
  .extend({
    id: text,
    family: text,
    target: text.optional(),
    split: z.enum(['development', 'holdout']),
    solved: z.boolean().nullable(),
    seconds: amount.nullable(),
    tokens: count.nullable(),
    calls: count.nullable(),
  })
  .strict()
export type ForecastRow = z.infer<typeof forecastRowSchema>
export type ForecastQuery = z.infer<typeof querySchema>
type Row = ForecastRow
type Gate = 'passed' | 'failed' | 'inconclusive' | 'untested'
type State = 'validated' | 'experimental' | 'unknown'
type Resource = 'tokens' | 'seconds' | 'calls'

function check(input: Row[]) {
  const rows = forecastRowSchema.array().parse(input)
  const splits = new Map<string, string>()
  const targets = new Map<string, string>()
  const identities = new Map<string, string>()
  const keys = new Set<string>()
  const dimensions = new Map<string, number>()
  for (const r of rows) {
    const key = JSON.stringify([r.id, r.horizon, r.boundary])
    if (r.boundary >= r.horizon) throw Error('Already at this horizon')
    if (keys.has(key)) throw Error('Duplicate forecast observation')
    keys.add(key)
    const identity = JSON.stringify([r.target, r.family, r.split, r.scope, r.cohort])
    if (identities.has(r.id) && identities.get(r.id) !== identity)
      throw Error('Run identity changed between windows')
    identities.set(r.id, identity)
    if (splits.has(r.family) && splits.get(r.family) !== r.split)
      throw Error('Family crosses split')
    splits.set(r.family, r.split)
    if (r.target) {
      if (targets.has(r.target) && targets.get(r.target) !== r.family)
        throw Error('Target crosses families')
      targets.set(r.target, r.family)
    }
    const scope = series(r)
    if (dimensions.has(scope) && dimensions.get(scope) !== r.features.length)
      throw Error('Feature schema changed')
    dimensions.set(scope, r.features.length)
  }
  return rows
}
const series = (r: ForecastQuery) => JSON.stringify([r.scope, r.cohort, r.boundary])
const groups = (rows: { family: string }[]) => new Set(rows.map((r) => r.family)).size

// The manifest order is fixed before observing labels. Never replace a censored representative.
function support(rows: Row[]) {
  const cases = [...group(rows, (r) => r.family).values()].map((rs) => rs[0])
  const positive = cases.filter((r) => r.solved === true).length
  const negative = cases.filter((r) => r.solved === false).length
  return { groups: cases.length, positive, negative, unknown: cases.length - positive - negative }
}

function cost(rows: Row[], test: Row[], resource: Resource) {
  const train = rows.filter((r) => r[resource] !== null)
  const observed = test.filter((r) => r[resource] !== null)
  const value = (r: Row) => r[resource]!
  const summary = (rs: Row[]) => ({ p50: quantile(rs, value, 0.5), p90: quantile(rs, value, 0.9) })
  const pooled = summary(train)
  const represented = group(
    observed.filter((r) => r.costStratum),
    (r) => r.costStratum!,
  )
  const strata = new Map<string, typeof pooled>()
  for (const [key, rs] of group(
    train.filter((r) => r.costStratum),
    (r) => r.costStratum!,
  ))
    if (groups(represented.get(key) ?? []) >= 30) strata.set(key, summary(rs))
  const fine = (r: ForecastQuery) => strata.get(r.costStratum ?? '') ?? pooled
  function evaluate(predict: (r: Row) => typeof pooled) {
    const cases = train.length ? observed : []
    const delta = (r: Row, q: 'p50' | 'p90') => value(r) - predict(r)[q]!
    const loss = (difference: number, q: number) => Math.max(q * difference, (q - 1) * difference)
    const pinball50 = mean(cases, (r) => loss(delta(r, 'p50'), 0.5))
    const pinball90 = mean(cases, (r) => loss(delta(r, 'p90'), 0.9))
    const coverage = mean(cases, (r) => Number(delta(r, 'p90') <= 0))
    return {
      medianAbsoluteError: quantile(cases, (r) => Math.abs(delta(r, 'p50')), 0.5),
      pinball50,
      pinball90,
      coverage,
      coverage95: rateInterval(coverage, groups(cases)),
      excess: mean(cases, (r) => Math.max(0, delta(r, 'p90'))),
      loss: pinball50 === null || pinball90 === null ? null : (pinball50 + pinball90) / 2,
    }
  }
  const baseline = evaluate(() => pooled)
  const challenger = strata.size ? evaluate(fine) : null
  const enough = groups(observed) >= 30
  const replace =
    enough &&
    challenger !== null &&
    baseline.loss !== null &&
    baseline.loss > 0 &&
    challenger.loss! <= 0.9 * baseline.loss &&
    challenger.coverage! >= baseline.coverage!
  const result = replace ? challenger : baseline
  function judge(coverage: number | null): Gate {
    if (!train.length || !test.length) return 'untested'
    if (!enough || coverage === null) return 'inconclusive'
    return coverage >= 0.85 ? 'passed' : 'failed'
  }
  const gate = judge(result.coverage)
  return {
    report: {
      ...pooled,
      ...result,
      gate,
      method: replace ? 'stratified' : 'pooled',
      strata: Object.fromEntries(strata),
      baseline,
      challenger,
      developmentGroups: groups(train),
      holdoutGroups: groups(observed),
      missing: test.length - observed.length,
    },
    assess: (q: ForecastQuery) => {
      const interval = replace ? fine(q) : pooled
      const valid = interval === pooled ? judge(baseline.coverage) === 'passed' : gate === 'passed'
      const state: State = valid ? 'validated' : train.length ? 'experimental' : 'unknown'
      return { state, ...(valid ? interval : { p50: null, p90: null }) }
    },
  }
}

const labelled = (r: Row) => r.solved !== null
const canFit = ({ positive, negative }: ReturnType<typeof support>) =>
  positive >= 10 && negative >= 10
const brier = (r: Row, p: number) => (Number(r.solved) - p) ** 2
function baselines(rows: Row[]) {
  const train = rows.filter(labelled)
  const n = groups(train)
  const frequency = ((mean(train, (r) => Number(r.solved)) ?? 0) * n + 1) / (n + 2)
  const rated = train.filter((r) => r.difficulty !== null)
  const fit =
    canFit(support(rows)) && canFit(support(rows.filter((r) => r.difficulty !== null)))
      ? logistic(rated, (r) => [r.difficulty!])
      : null
  return {
    frequency,
    difficulty: (r: Row) =>
      r.difficulty === null ? frequency : (fit?.([r.difficulty]) ?? frequency),
  }
}

// Choose the comparator using only grouped development folds, falling back to the cheaper tie.
function comparator(rows: Row[]) {
  const model = baselines(rows)
  const families = [...group(rows, (r) => r.family).values()]
  let useRating = false
  if (canFit(support(rows)) && rows.some((r) => r.difficulty !== null)) {
    const folds = [0, 1, 2].map((i) => baselines(families.filter((_, j) => j % 3 !== i).flat()))
    const deltas = families.flatMap((rs, i) => {
      const fold = folds[i % 3]
      return familyValues(
        rs.filter(labelled),
        (r) => brier(r, fold.frequency) - brier(r, fold.difficulty(r)),
      )
    })
    useRating = deltas.reduce((a, b) => a + b, 0) > 0
  }
  return {
    ...model,
    name: useRating ? 'difficulty' : 'frequency',
    predict: (r: Row) => (useRating ? model.difficulty(r) : model.frequency),
  }
}

const bands = ['below_0.2', '0.2_to_0.5', 'above_0.5'] as const
const band = (p: number) => (p < 0.2 ? bands[0] : p <= 0.5 ? bands[1] : bands[2])
type Predictor = (xs: number[]) => number | null

function probability(train: Row[], test: Row[], earlier: Predictor[]) {
  const development = support(train)
  const holdout = support(test)
  const baseline = comparator(train)
  const model = canFit(development) ? logistic(train.filter(labelled), (r) => r.features) : null
  // Evaluate exactly the same cumulative predictor that assessment will use.
  const predict = (xs: number[]) => {
    const p = model?.(xs)
    return p === null || p === undefined
      ? null
      : earlier.reduce<number>((y, f) => Math.max(y, f(xs) ?? 0), p)
  }
  const observed = test.filter(labelled)
  const guesses = new Map(test.map((r) => [r, predict(r.features)]))
  const reliability = bands.map((name) => {
    const cases = observed.filter((r) => guesses.get(r) !== null && band(guesses.get(r)!) === name)
    const n = groups(cases)
    const predicted = mean(cases, (r) => guesses.get(r)!)
    const rate = mean(cases, (r) => Number(r.solved))
    return {
      name,
      groups: n,
      supported: n >= 10,
      predicted,
      rate,
      interval95: rateInterval(rate, n),
      gap: rate === null ? null : Math.abs(rate - predicted!),
    }
  })
  const supported = (p: number | null) =>
    p !== null ? reliability.find((b) => b.name === band(p) && b.supported) : undefined
  const scored = (r: Row) => Boolean(supported(guesses.get(r)!))
  const forecast = (r: Row) => (scored(r) ? guesses.get(r)! : baseline.predict(r))
  const coverage = mean(test, (r) => Number(scored(r)))
  const loss = (r: Row) => brier(r, forecast(r))
  const gain = (r: Row) => brier(r, baseline.predict(r)) - loss(r)
  const interval = pairedInterval(familyValues(observed, gain))
  const sensitivity = (extreme: (a: number, b: number) => number) =>
    mean(test, (r) => (labelled(r) ? loss(r) : extreme(forecast(r) ** 2, (1 - forecast(r)) ** 2)))!
  const enough =
    holdout.positive + holdout.negative >= 30 && holdout.positive >= 8 && holdout.negative >= 8
  const calibrated = reliability.every((b) => !b.supported || b.gap! <= 0.1)
  function judge(): Gate {
    if (!test.length) return 'untested'
    if (!model || !enough) return 'inconclusive'
    if (!calibrated || coverage === null || coverage < 0.8) return 'failed'
    if (!interval) return 'inconclusive'
    if (interval[0] > 0) return 'passed'
    return interval[1] <= 0 ? 'failed' : 'inconclusive'
  }
  const gate = judge()
  return {
    report: {
      gate,
      fitted: Boolean(model),
      observed: observed.length,
      unknown: test.length - observed.length,
      abstentions: test.filter((r) => !scored(r)).length,
      baseline: baseline.name,
      frequency: train.some(labelled) ? baseline.frequency : null,
      frequencyBrier: mean(observed, (r) => brier(r, baseline.frequency)),
      difficultyBrier: mean(observed, (r) => brier(r, baseline.difficulty(r))),
      baselineBrier: mean(observed, (r) => brier(r, baseline.predict(r))),
      brier: mean(observed, loss),
      scoredBrier: mean(observed.filter(scored), loss),
      improvement: mean(observed, gain),
      improvement95: interval,
      seed,
      coverage,
      sensitivity: test.length ? [sensitivity(Math.min), sensitivity(Math.max)] : null,
      reliability,
    },
    model,
    assess: (q: ForecastQuery) => {
      const p = predict(q.features)
      const bin = supported(p)
      const valid = gate === 'passed' && bin !== undefined
      const state: State = valid ? 'validated' : p === null ? 'unknown' : 'experimental'
      const interval95 = valid ? bin.interval95 : null
      return {
        state,
        probability: valid ? p : null,
        interval95,
        intervalWidth: interval95 ? interval95[1] - interval95[0] : null,
        intervalMethod: 'Hoeffding bound on held-out family success rate in the forecast band',
      }
    },
  }
}

function evaluate(rows: Row[], earlier: Predictor[]) {
  const train = rows.filter((r) => r.split === 'development')
  const test = rows.filter((r) => r.split === 'holdout')
  const seconds = cost(train, test, 'seconds')
  const calls = cost(train, test, 'calls')
  const tokens = cost(train, test, 'tokens')
  const odds = probability(train, test, earlier)
  const supportCounts = { development: support(train), holdout: support(test) }
  return {
    report: {
      support: supportCounts,
      development: train.length,
      holdout: test.length,
      costs: { seconds: seconds.report, calls: calls.report, tokens: tokens.report },
      probability: odds.report,
    },
    model: odds.model,
    assess: (q: ForecastQuery) => {
      const forecast = odds.assess(q)
      const costs = { seconds: seconds.assess(q), tokens: tokens.assess(q), calls: calls.assess(q) }
      const reasons: string[] = []
      if (!train.length) reasons.push('unsupported_scope_or_horizon')
      else if (!odds.model) reasons.push('insufficient_independent_families')
      else if (forecast.state === 'unknown') reasons.push('unsupported_features')
      else if (forecast.state !== 'validated') reasons.push('unvalidated_probability')
      if (Object.values(costs).some((x) => x.state !== 'validated'))
        reasons.push('cost_profile_missing')
      return {
        scope: q.scope,
        cohort: q.cohort,
        horizon: q.horizon,
        boundary: q.boundary,
        support: supportCounts,
        ...forecast,
        costs,
        reasons,
      }
    },
  }
}

function horizons(rows: Row[]) {
  return [...group(rows, (r) => String(r.horizon)).values()].sort(
    (a, b) => a[0].horizon - b[0].horizon,
  )
}

export function reportForecasts(input: Row[]) {
  return [...group(check(input), series).values()].flatMap((rows) => {
    const earlier: Predictor[] = []
    return horizons(rows).map((window) => {
      const { scope, cohort, boundary, horizon } = window[0]
      const result = evaluate(window, earlier)
      if (result.model) earlier.push(result.model)
      return { scope, cohort, boundary, horizon, ...result.report }
    })
  })
}

export function assessForecast(input: Row[], query: ForecastQuery) {
  const q = querySchema.parse(query)
  const rows = check(input).filter((r) => series(r) === series(q) && r.horizon <= q.horizon)
  const earlier: Predictor[] = []
  for (const window of horizons(rows)) {
    const result = evaluate(window, earlier)
    if (window[0].horizon === q.horizon) return result.assess(q)
    if (result.model) earlier.push(result.model)
  }
  return evaluate([], []).assess(q)
}

export function budgetForFloor(forecasts: ReturnType<typeof assessForecast>[], floor: number) {
  z.number().min(0).max(1).parse(floor)
  if (new Set(forecasts.map((f) => JSON.stringify([f.scope, f.cohort, f.boundary]))).size > 1)
    throw Error('Incompatible forecasting scope')
  const tested = forecasts
    .filter((f) => f.state === 'validated' && f.interval95)
    .sort((a, b) => a.horizon - b.horizon)
  const best = tested.find(
    (f) => f.interval95![0] >= floor && f.probability !== null && f.probability >= floor,
  )
  return {
    horizon: best?.horizon ?? null,
    reason: best
      ? 'meets_floor'
      : tested.length
        ? 'no_tested_budget_meets_floor'
        : 'insufficient_evidence',
  }
}

const stopCase = z.object({
  family: text,
  stopped: z.boolean(),
  solved: z.boolean().nullable(),
  seconds: amount,
  tokens: count,
  savedSeconds: z.number(),
  savedTokens: z.int(),
  invariantFailed: z.boolean().optional(),
})
export type StopCase = z.infer<typeof stopCase>

// One trace per case. Include unchanged decisions and the cost of already dispatched work.
// The first proposed stop in each family is fixed before opening outcomes.
export function stoppingGate(input: StopCase[]) {
  const cases = stopCase.array().parse(input)
  const stops = cases.filter((r) => r.stopped)
  const independentStops = groups(stops)
  const missed = stops.filter((r) => r.solved).length
  const incomplete = cases.filter((r) => r.solved === null).length
  const upper95 =
    independentStops && !missed && !incomplete ? 1 - 0.05 ** (1 / independentStops) : null
  const invalid = cases.some(
    (r) =>
      r.invariantFailed ||
      r.savedSeconds > r.seconds ||
      r.savedTokens > r.tokens ||
      (!r.stopped && (r.savedSeconds > 0 || r.savedTokens > 0)),
  )
  const sum = (field: 'seconds' | 'tokens' | 'savedSeconds' | 'savedTokens') =>
    cases.reduce((n, r) => n + r[field], 0)
  const savedSeconds = sum('savedSeconds')
  const savedTokens = sum('savedTokens')
  const timeFraction = sum('seconds') ? savedSeconds / sum('seconds') : null
  const tokenFraction = sum('tokens') ? savedTokens / sum('tokens') : null
  const both = cases.some((r) => r.solved) && cases.some((r) => r.solved === false)
  const gate: Gate = !cases.length
    ? 'untested'
    : invalid || missed || savedSeconds < 0 || savedTokens < 0
      ? 'failed'
      : !both || upper95 === null || upper95 > 0.05
        ? 'inconclusive'
        : Math.max(timeFraction ?? 0, tokenFraction ?? 0) >= 0.15
          ? 'passed'
          : 'failed'
  return {
    gate,
    eligible: cases.length,
    changed: stops.length,
    unchanged: cases.length - stops.length,
    independentStops,
    missed,
    incomplete,
    upper95,
    savedSeconds,
    savedTokens,
    timeFraction,
    tokenFraction,
  }
}

const block = z.object({
  id: text,
  offered: z.int().positive(),
  writer: count,
  costOnly: count,
  candidate: count,
  capViolation: z.boolean(),
  unknownUsage: z.boolean(),
  cohortBreach: z.boolean(),
})
export type PortfolioBlock = z.infer<typeof block>

// Each row represents one independent matched block with the same offered pool for all policies.
export function portfolioGate(input: PortfolioBlock[], plannedBlocks: number) {
  z.int().positive().parse(plannedBlocks)
  const blocks = block.array().parse(input)
  if (new Set(blocks.map((b) => b.id)).size !== blocks.length)
    throw Error('Duplicate campaign block')
  if (blocks.some((b) => Math.max(b.writer, b.costOnly, b.candidate) > b.offered))
    throw Error('More successes than targets')
  const offered = blocks.reduce((n, b) => n + b.offered, 0)
  function compare(key: 'writer' | 'costOnly') {
    const gain = offered ? blocks.reduce((n, b) => n + b.candidate - b[key], 0) / offered : null
    const interval95: Interval | null = pairedInterval(
      blocks.map((b) => (b.candidate - b[key]) / b.offered),
      blocks.map((b) => b.offered),
    )
    return { gain, interval95 }
  }
  const writer = compare('writer')
  const costOnly = compare('costOnly')
  const violation = blocks.some((b) => b.capViolation || b.unknownUsage || b.cohortBreach)
  const gate: Gate = !blocks.length
    ? 'untested'
    : violation
      ? 'failed'
      : blocks.length !== plannedBlocks || plannedBlocks < 2
        ? 'inconclusive'
        : writer.gain! < 0.05 || costOnly.gain! <= 0
          ? 'failed'
          : writer.interval95 &&
              writer.interval95[0] > 0 &&
              costOnly.interval95 &&
              costOnly.interval95[0] > 0
            ? 'passed'
            : 'inconclusive'
  return { gate, blocks: blocks.length, plannedBlocks, offered, writer, costOnly, seed }
}
