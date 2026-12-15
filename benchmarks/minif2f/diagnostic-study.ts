import assert from 'node:assert/strict'
import { seed } from '../../server/forecast/statistics.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { study, type Environment } from './budget-study.ts'
import { orderWaves, waves } from './paired-waves.ts'
import { localize, type ErrorSite } from './diagnostic-localization.ts'
import type { Case } from './targeted-panel.ts'
import { insert, path, promptFor, type Pair } from './targeted-study.ts'

export const config = {
  id: 'diagnostic-repair-1',
  model: study.model,
  effort: 'medium',
  format: 'attempt',
  level: study.levels.medium,
  checkerMs: study.checkerMs,
  max: 18,
  minimum: 12,
  writers: 3,
  tokens: 300000,
  seconds: 3600,
  reserve: 1200,
  wallPerTask: 15000,
  activePerTask: 25000,
  tokensPerTask: 12000,
  minSaving: 0.15,
} as const
const { writers } = config
const arms = ['targeted', 'whole'] as const
type Arm = (typeof arms)[number]
const both = <T>(f: (a: Arm) => T) => ({ targeted: f('targeted'), whole: f('whole') })
type Row = Pair & { settledMs: ReturnType<typeof clocks> }
const clocks = (screenMs: number) => ({ targeted: screenMs, whole: 0 })
const success = (p: Pair, a: Arm) => Number(p.results[a].status === 'verified')

export function route(parents: (Omit<Case, 'gap' | 'ms'> & { sites?: ErrorSite[] })[]) {
  const seen = new Set<string>(),
    cases: Case[] = []
  const hits = []
  for (const p of parents) {
    const gap = localize(p.task, p.proof, {
      ok: false,
      source: p.source,
      log: p.log,
      sites: p.sites,
    })
    if (!gap) continue
    hits.push(gap)
    if (seen.has(p.task.family)) continue
    seen.add(p.task.family)
    cases.push({ ...p, gap, ms: 0 })
  }
  const count = Math.min(config.max, 6 * Math.floor(cases.length / 6))
  return { cases: cases.slice(0, count), scanned: parents.length, hits, families: seen.size }
}

const prompt = (c: Case, a: Arm) => promptFor(c, a, true)
export const schedule = (cases: Case[]) => orderWaves(cases, config, arms, prompt)

function savingsInterval(rows: Row[], screenMs: number) {
  const blocks = []
  for (let i = 0; i < rows.length; i += writers) {
    const part = rows.slice(i, i + writers)
    blocks.push(both((a) => path(part, a, 0).used.activeMs))
  }
  if (blocks.length < 2 || blocks.some((b) => !b.whole)) return null
  const scores = []
  let state = seed
  for (let i = 0; i < 2000; i++) {
    let targeted = screenMs,
      whole = 0
    for (let k = 0; k < blocks.length; k++) {
      state ^= state << 13
      state ^= state >>> 17
      state ^= state << 5
      const b = blocks[Math.floor(((state >>> 0) * blocks.length) / 2 ** 32)]
      targeted += b.targeted
      whole += b.whole
    }
    scores.push(1 - targeted / whole)
  }
  scores.sort((a, b) => a - b)
  return scores.at(0) === scores.at(-1) ? null : [scores[49], scores[1949]]
}

export function summarize(
  rows: Row[],
  planned: number,
  screenMs: number,
  wall: ReturnType<typeof clocks>,
  stop: string,
) {
  assert(rows.length % writers === 0 && rows.length <= planned)
  const cap = planned * config.wallPerTask
  const screen = clocks(screenMs)
  const totals = both((a) => path(rows, a, screen[a]))
  const deadline = both((a) => {
    const inTime = rows.filter((p) => p.settledMs[a] <= cap)
    return { settled: inTime.length, verified: inTime.reduce((n, p) => n + success(p, a), 0) }
  })
  const prefix = (tokens: number, ms: number) => ({
    tokens,
    ms,
    ...both((a) => path(rows, a, screen[a], tokens, ms)),
  })
  const { targeted: t, whole: w } = totals
  const saving = w.used.activeMs ? 1 - t.used.activeMs / w.used.activeMs : null
  const interval = savingsInterval(rows, screenMs)
  const signal =
    stop === 'complete' &&
    rows.length === planned &&
    saving !== null &&
    saving >= config.minSaving &&
    t.used.tokens <= w.used.tokens &&
    wall.targeted < wall.whole &&
    t.verified >= w.verified &&
    deadline.targeted.verified > deadline.whole.verified
  const shared = rows.filter((p) => success(p, 'targeted') && success(p, 'whole')).length
  return {
    totals,
    shared,
    only: both((a) => totals[a].verified - shared),
    neither: rows.length - t.verified - w.verified + shared,
    wall,
    deadline: { ms: cap, ...deadline },
    saving,
    interval,
    fixed: prefix(planned * config.tokensPerTask, planned * config.activePerTask),
    joint: prefix(
      Math.min(t.used.tokens, w.used.tokens),
      Math.min(t.used.activeMs, w.used.activeMs),
    ),
    signal,
    supported: signal && rows.length >= 18 && (interval?.[0] ?? 0) > 0,
    enabled: false,
  }
}

export async function run(
  db: BudgetLedger,
  cases: Case[],
  scope: string,
  panel: string,
  screenMs: number,
  io?: Environment,
) {
  assert(Number.isSafeInteger(screenMs) && screenMs > 0 && screenMs <= 10000)
  const { wall, ...outcome } = await waves(db, cases, scope, panel, screenMs, io, {
    config,
    arms,
    prompt,
    assemble: (c, a) => (a === 'targeted' ? (fragment) => insert(c, fragment) : undefined),
    annotate: (_c, _a, _bill, record) => record,
    early: (rows, wall) =>
      rows.length === 12 &&
      (arms.every((a) => wall[a] >= cases.length * config.wallPerTask) ||
        arms.every((a) => path(rows, a, 0).verified === 0))
        ? 'closed'
        : null,
  })
  return {
    ...outcome,
    comparison: summarize(outcome.pairs, cases.length, screenMs, wall, outcome.stop),
  }
}
