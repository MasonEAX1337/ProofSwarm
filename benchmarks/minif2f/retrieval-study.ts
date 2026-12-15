import assert from 'node:assert/strict'
import { pairedInterval } from '../../server/forecast/statistics.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { sha } from '../../verifier/official/pins.ts'
import { study, type Environment, type Charge } from './budget-study.ts'
import { orderWaves, waves, type WaveRow } from './paired-waves.ts'
import type { Parent } from './targeted-panel.ts'
import { auditRepair, path, tail } from './targeted-study.ts'
import { mentions, missing, unknowns, repairText, type Repair } from './premises.ts'

export const config = {
  id: 'mathlib-retrieval-1',
  model: study.model,
  effort: 'medium',
  format: 'attempt',
  level: study.levels.medium,
  checkerMs: study.checkerMs,
  max: 30,
  minimum: 18,
  writers: 3,
  tokens: 480000,
  seconds: 3600,
  reserve: 1200,
  screenLimit: 360000,
  wallPerTask: 20000,
  activePerTask: 35000,
  tokensPerTask: 12000,
  gain: 0.1,
  alpha: 0.05,
} as const
const arms = ['retrieval', 'whole'] as const
type Arm = (typeof arms)[number]
const both = <T>(f: (a: Arm) => T) => ({ retrieval: f('retrieval'), whole: f('whole') })

export function select(parents: Parent[], excluded: Set<string>) {
  const pool = new Map<string, Parent & { name: string }>()
  let hits = 0
  for (const p of parents) {
    const name = missing(p)
    if (!name || excluded.has(p.task.family)) continue
    hits++
    const old = pool.get(p.task.family)
    if (
      !old ||
      p.log.length < old.log.length ||
      (p.log.length === old.log.length && p.source < old.source)
    )
      pool.set(p.task.family, { ...p, name })
  }
  const key = (p: Parent) => sha(config.id + '|pick|' + p.task.family)
  const eligible = [...pool.values()].sort((a, b) => (key(a) < key(b) ? -1 : 1))
  const count = Math.min(config.max, 6 * Math.floor(eligible.length / 6))
  return { scanned: parents.length, hits, families: pool.size, selected: eligible.slice(0, count) }
}
export const schedule = (cases: Repair[]) => orderWaves(cases, config, arms, repairText)

// Measure both arms against the same hidden list. A textual match cannot
// certify use, and a repeated spelling may resolve in a changed context.
function annotate(c: Repair, _a: Arm, bill: Charge, record: ReturnType<typeof auditRepair>) {
  const { proof, checks } = bill.evidence
  const log = checks[0]?.log ?? ''
  const misses = unknowns(log)
  return {
    ...record,
    listed: !!proof && c.suggestions.some((x) => mentions(proof, x.name)),
    repeated: !!proof && mentions(proof, c.name),
    unknown: misses.length > 0,
    firstUnknown: /^Unknown (?:constant|identifier) `/.test(log),
    sameError: misses.includes(c.name),
  }
}
type Row = WaveRow<Arm, ReturnType<typeof annotate>>
const won = (r: Row, a: Arm) => Number(r.results[a].status === 'verified')
function counts(rows: Row[]) {
  const delta = rows.map((r) => won(r, 'retrieval') - won(r, 'whole'))
  const only = {
    retrieval: delta.filter((d) => d === 1).length,
    whole: delta.filter((d) => d === -1).length,
  }
  const shared = rows.filter((r) => won(r, 'retrieval') && won(r, 'whole')).length
  return { delta, only, shared, neither: rows.length - shared - only.retrieval - only.whole }
}
export function early(n: number, planned: number, w: number, l: number, shared: number) {
  if (n < 12 || n === planned) return null
  if (n === 12 && w + l + shared === 0) return 'no-solves'
  const best = w + planned - n
  return best - l < planned * config.gain || tail(best, l) > config.alpha ? 'unreachable' : null
}
export function summarize(
  rows: Row[],
  planned: number,
  screenMs: number,
  wall: Record<Arm, number>,
  stop: string,
) {
  const { delta, only, neither, shared } = counts(rows)
  const screen = { retrieval: screenMs, whole: 0 }
  const totals = both((a) => path(rows, a, screen[a]))
  const prefix = (tokens: number, ms: number) => ({
    tokens,
    ms,
    ...both((a) => path(rows, a, screen[a], tokens, ms)),
  })
  const cap = planned * config.wallPerTask
  const deadline = {
    ms: cap,
    ...both((a) => {
      const inTime = rows.filter((r) => r.settledMs[a] <= cap)
      return { settled: inTime.length, verified: inTime.reduce((s, r) => s + won(r, a), 0) }
    }),
  }
  const diagnostics = both((a) => {
    const count = (key: 'listed' | 'repeated' | 'unknown' | 'sameError' | 'firstUnknown') =>
      rows.filter((r) => r.results[a][key]).length
    return {
      listed: count('listed'),
      repeated: count('repeated'),
      unknown: count('unknown'),
      sameError: count('sameError'),
      firstUnknown: count('firstUnknown'),
      listedVerified: rows.filter((r) => won(r, a) && r.results[a].listed).length,
    }
  })
  const t = totals.retrieval.used,
    w = totals.whole.used
  const joint = prefix(Math.min(t.tokens, w.tokens), Math.min(t.activeMs, w.activeMs))
  const complete = stop === 'complete' && rows.length === planned
  const p = complete ? tail(only.retrieval, only.whole) : null
  const gain = rows.length ? (only.retrieval - only.whole) / rows.length : null
  const interval = complete ? pairedInterval(delta) : null
  const replicate =
    p !== null &&
    p <= config.alpha &&
    gain !== null &&
    gain >= config.gain &&
    joint.retrieval.verified > joint.whole.verified &&
    deadline.retrieval.verified >= deadline.whole.verified
  return {
    totals,
    only,
    shared,
    neither,
    diagnostics,
    wall,
    deadline,
    fixed: prefix(planned * config.tokensPerTask, planned * config.activePerTask),
    joint,
    gain,
    interval,
    p,
    replicate,
    enabled: false,
  }
}

export async function run(
  db: BudgetLedger,
  cases: Repair[],
  scope: string,
  panel: string,
  screenMs: number,
  io?: Environment,
) {
  assert(Number.isSafeInteger(screenMs) && screenMs > 0 && screenMs <= config.screenLimit)
  const { wall, ...outcome } = await waves(db, cases, scope, panel, screenMs, io, {
    config,
    arms,
    includeSetup: true,
    prompt: repairText,
    annotate,
    early: (rows) => {
      const { only, shared } = counts(rows)
      return early(rows.length, cases.length, only.retrieval, only.whole, shared)
    },
  })
  return {
    ...outcome,
    comparison: summarize(outcome.pairs, cases.length, screenMs, wall, outcome.stop),
  }
}
