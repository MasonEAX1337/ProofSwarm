import type { BudgetLedger } from '../forecast/ledger.ts'
import type { progress } from './ladder.ts'
import type { Target } from './assembly.ts'
import { extensionLimits } from './call-allocation.ts'

export const panel = [
  ['Erdos602.erdos_602.variants.countable_index', 'IsMonochromatic HasPropertyB', 32],
  ['OeisA217703.conjecture_2', 'a', 42],
  [
    'EquationalTheories_677_255.Equation677_not_implies_Equation255',
    'Magma Equation255 Equation677',
    43,
  ],
  ['Erdos494.erdos_494.variants.product', 'prodMultiset', 31],
  ['Green3.green_3', '', 43],
  ['HyperperfectNumber.two_hyperperfect_characterization', 'IsHyperperfect', 43],
  ['Green22.green_22.variants.moreira_infinite', '', 31],
  ['Erdos915.erdos_915.variants.edge_disjoint', '', 35],
  ['OeisA247824.conjecture_2', 'a', 42],
  ['Erdos1111.erdos_1111.variants.three_three', 'Anticomplete', 32],
  ['Mathoverflow486451.exists_semiring_unique_left_maximal_not_unique_right_maximal', '', 43],
  ['Erdos405.erdos_405', '', 43],
  ['Erdos395.erdos_395.variants.one', 'signedSumCount', 31],
  ['SixStandardDeviations.six_standard_deviations', '', 43],
  ['Erdos46.erdos_46.variants.positive_rat', '', 31],
] as const
export const study = {
  key: 'final-evaluation-01',
  limits: extensionLimits,
  total: { calls: 540, tokens: 17550000, seconds: 324000 },
} as const

// Separately authorized suffix. Never resume or refund the first ledger.
export const completion = {
  key: 'final-completion-01',
  limits: study.limits,
  total: { calls: 396, tokens: 12870000, seconds: 237600 },
  panel: panel.slice(4),
  parent: {
    manifest: '87ba4f5ed8e0850b21e7943890db105f6c900616b38a6bac3b161201ab1be8e5',
    ledger: 'ab1f413cdcaee1c0f260fa2c9c40351df4786bcf1dc0ef53237b44b85cfaee11',
    replay: 'd6cbb814a34ba21e11a459338d106914f3bfd91e929fd4236a3ecd178e8f671d',
  },
} as const

// Nineteen unopened assignments and the unspent balance of one solo arm.
export const balance = {
  key: 'final-balance-01',
  panel: panel.slice(8),
  limited: panel[8][0] + '/solo',
  finished: panel[8][0] + '/independent',
  debit: { calls: 1, tokens: 44346, seconds: 764 },
  limitedCaps: { calls: 11, tokens: 345654, seconds: 6436 },
  limits: study.limits,
  total: { calls: 239, tokens: 7755654, seconds: 143236 },
  parent: {
    manifest: '911d0760d9edf9a72c8e7948108c977ef344bbd27aa26ae89a3467d52b7b613f',
    ledger: 'a14241afee72cc9bb495816ec6eecaeebd965926cc7af3a2773035f4e898cb17',
    replay: 'c6592edd99ac65ec0dd40388497187cc1bb7a01b64196a215693fe4dcecdd16d',
  },
} as const

// Leave the existing serial verification reserve untouched. Stamp the
// decision boundary first so replay computes the same integer number of seconds.
export function writerSeconds(available: number, need: number) {
  return 900 + Math.max(0, Math.min(2700, Math.floor(available - need - 5)))
}

type Rows = ReturnType<BudgetLedger['events']>
type Outcome = boolean | null
type Pair = [Outcome, Outcome]
const arms = ['solo', 'independent', 'cooperative'] as const
type Arm = (typeof arms)[number]
function cdf(n: number, k: number, p: number) {
  let mass = 0,
    choose = 1
  for (let i = 0; i <= k; i++) {
    mass += choose * p ** i * (1 - p) ** (n - i)
    choose = (choose * (n - i)) / (i + 1)
  }
  return mass
}
// 97.5% exact marginal bounds for the win and loss cells. Bonferroni
// subtraction covers the paired risk difference with at least 95% confidence
// under independent, identically distributed families.
function upper(n: number, k: number) {
  if (k === n) return 1
  let a = 0,
    b = 1
  for (let i = 0; i < 60; i++) {
    const mid = (a + b) / 2
    if (cdf(n, k, mid) > 0.0125) a = mid
    else b = mid
  }
  return b
}
export function paired(pairs: Pair[]) {
  const n = pairs.length
  const count = (a: boolean, b: boolean) => pairs.filter(([x, y]) => x === a && y === b).length
  const wins = count(true, false),
    losses = count(false, true),
    both = count(true, true),
    neither = count(false, false)
  const missing = n - wins - losses - both - neither
  const bounds = !n
    ? null
    : [false, true].map(
        (best) => pairs.reduce((s, [a, b]) => s + Number(a ?? best) - Number(b ?? !best), 0) / n,
      )
  return {
    n,
    wins,
    losses,
    both,
    neither,
    missing,
    bounds,
    difference: missing || !n ? null : (wins - losses) / n,
    interval:
      missing || !n
        ? null
        : [1 - upper(n, n - wins) - upper(n, losses), upper(n, wins) + upper(n, n - losses) - 1],
    p: missing || !n ? null : Math.min(1, 2 * cdf(wins + losses, Math.min(wins, losses), 0.5)),
  }
}
export function summary(result: ReturnType<typeof progress>, rows: Rows, targets: Target[]) {
  const blocks = targets.map((t) => {
    const runs = result.runs.filter((r) => r.target === t.id)
    const outcome = (arm: Arm) => runs.find((r) => r.arm === arm)?.solved ?? null
    const cap = runs.length === 3 ? Math.min(...runs.map((r) => r.calls)) : null
    const prefix = (arm: Arm, limit: number | null) => {
      if (limit === null || outcome(arm) === null) return null
      const run = t.id + '/' + arm
      let calls = 0
      for (const e of rows) {
        if (e.kind === 'reserve' && e.request.run === run) {
          if (calls + e.request.width > limit) break
          calls += e.request.width
        }
      }
      const r = runs.find((x) => x.arm === arm)!
      return { calls, solved: calls === 0 ? null : r.solved && r.calls <= calls }
    }
    return {
      target: t.id,
      difficulty: t.difficulty,
      solo: outcome('solo'),
      independent: outcome('independent'),
      cooperative: outcome('cooperative'),
      horizon: cap,
      common: arms.map((a) => prefix(a, cap)),
      six: arms.map((a) => prefix(a, 6)),
    }
  })
  function contrast(a: Arm, b: Arm) {
    return paired(blocks.map((x) => [x[a], x[b]]))
  }
  function sensitivity(horizon: 'common' | 'six') {
    const pair = (a: Arm, b: Arm) =>
      paired(
        blocks.map((x) => [
          x[horizon][arms.indexOf(a)]?.solved ?? null,
          x[horizon][arms.indexOf(b)]?.solved ?? null,
        ]),
      )
    return {
      primary: pair('cooperative', 'solo'),
      parallel: pair('independent', 'solo'),
      sharing: pair('cooperative', 'independent'),
    }
  }
  const joint = new Set(blocks.filter((x) => x.solo && x.cooperative).map((x) => x.target))
  const sharedTime = (arm: Arm) =>
    result.runs
      .filter((r) => joint.has(r.target) && r.arm === arm)
      .reduce((acc, r) => acc + r.firstVerifiedMs!, 0)
  const band = (high: boolean) =>
    paired(blocks.filter((x) => x.difficulty >= 40 === high).map((x) => [x.cooperative, x.solo]))
  const totals = Object.fromEntries(
    arms.map((arm) => {
      const runs = result.runs.filter((r) => r.arm === arm)
      const ids = new Set(runs.map((r) => r.run))
      const sum = (fn: (r: (typeof runs)[number]) => number) => runs.reduce((s, r) => s + fn(r), 0)
      const events = rows.filter((e) => e.kind === 'decision' && ids.has(e.run))
      const solved = runs.filter((x) => x.solved).length
      const specialists = rows.flatMap((e) =>
        e.kind === 'reserve' && ids.has(e.request.run)
          ? (e.request.context.jobs as { session: string }[]).filter((j) =>
              /\/(?:specialist|lemma[01])$/.test(j.session),
            )
          : [],
      )
      return [
        arm,
        {
          finished: runs.length,
          solved,
          failedTokens: sum((x) => (x.solved ? 0 : x.known)),
          failedMs: sum((x) => (x.solved ? 0 : x.elapsedMs)),
          tokensPerSolve: solved ? sum((x) => x.known) / solved : null,
          specialistCalls: specialists.length,
          planningTurns: events.filter((e) => e.kind === 'decision' && e.detail.route === 'split')
            .length,
          calls: sum((x) => x.calls),
          tokens: sum((x) => x.known),
          input: sum((x) => x.input!),
          output: sum((x) => x.output!),
          reasoning: sum((x) => x.reasoning!),
          cached: sum((x) => x.cached!),
          writerMs: sum((x) => x.writerMs),
          overlapMs: sum((x) => x.overlapMs),
          elapsedMs: sum((x) => x.elapsedMs),
          reviewMs: sum((x) => x.reviewMs),
          invalid: events.filter((e) => e.kind === 'decision' && e.detail.invalid).length,
          helpers: sum((x) => x.helpers),
          assembled: runs.filter((x) => x.solved && x.assembly).length,
          handoffs: events.filter(
            (e) => e.kind === 'decision' && (e.detail.split || e.detail.qualified),
          ).length,
        },
      ]
    }),
  )
  return {
    armOrder: arms,
    blocks,
    complete: blocks.filter((x) => x.horizon !== null).length,
    primary: contrast('cooperative', 'solo'),
    parallel: contrast('independent', 'solo'),
    sharing: contrast('cooperative', 'independent'),
    arms: totals,
    bands: { under40: band(false), atLeast40: band(true) },
    common: sensitivity('common'),
    six: sensitivity('six'),
    shared: {
      solved: joint.size,
      soloMs: joint.size ? sharedTime('solo') : null,
      cooperativeMs: joint.size ? sharedTime('cooperative') : null,
    },
    accounting: {
      status: result.status,
      reason: result.reason,
      tokens: result.tokens,
      known: result.known,
      calls: result.calls,
      settled: result.settled,
      unknown: result.unknown,
      elapsedMs: result.elapsedMs,
      active: result.active,
    },
  }
}
