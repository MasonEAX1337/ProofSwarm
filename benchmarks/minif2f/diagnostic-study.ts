import assert from 'node:assert/strict'
import { seed } from '../../server/forecast/statistics.ts'
import type { BudgetLedger, Reservation } from '../../server/forecast/ledger.ts'
import { sha } from '../../verifier/official/pins.ts'
import {
  cost,
  dispatch,
  observations,
  study,
  type Charge,
  type Environment,
  type Receipt,
  type Slot,
} from './budget-study.ts'
import { hash } from './panel.ts'
import { serialVerifier } from './difficulty-parallel.ts'
import { three } from './priority-workers.ts'
import { schemaHash } from './submissions.ts'
import { localize, type ErrorSite } from './diagnostic-localization.ts'
import type { Case } from './targeted-panel.ts'
import { auditRepair, insert, path, promptFor, type Pair } from './targeted-study.ts'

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
const { id, level, writers } = config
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

export function schedule(cases: Case[]) {
  assert(cases.length >= config.minimum && cases.length <= config.max && cases.length % 6 === 0)
  assert.equal(new Set(cases.map((c) => c.task.family)).size, cases.length)
  assert.equal(new Set(cases.map((c) => c.task.statementHash)).size, cases.length)
  const rank = (c: Case) => sha(id + '|' + c.task.statementHash)
  return [...cases]
    .sort((a, b) => (rank(a) < rank(b) ? -1 : 1))
    .map((c, index) => {
      const wave = Math.floor(index / writers)
      const order: Arm[] = [...arms]
      if ((parseInt(sha(id + '|order|' + Math.floor(wave / 2))[0], 16) + wave) % 2) order.reverse()
      return { c, index, order, prompts: both((a) => sha(promptFor(c, a, true))) }
    })
}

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
  const assignment = schedule(cases)
  const observe = observations(panel)
  const acquireVerifier = serialVerifier()
  const physical = cost()
  const rows: Row[] = []
  const wall = clocks(screenMs)
  const windows: NonNullable<Receipt['verifierSlot']>[] = []
  const expected: string[] = [],
    launches: string[] = []
  let cursor = 0
  if (io) assert(!db.db.prepare('SELECT 1 FROM events LIMIT 1').get(), 'Already started')
  function mark(name: string, detail: Record<string, unknown>) {
    if (io) db.record(id, name, detail)
    const e = db.events(id)[cursor++]
    assert(e?.kind === 'decision' && e.run === name)
    assert.deepEqual(e.detail, detail)
    expected.push(e.digest)
    return e
  }
  const start = mark('start', { scope, panel, config, screenMs, count: cases.length })
  const until = start.time + config.seconds * 1000
  let stop = 'complete'
  const budget = { tokens: level.tokens, calls: 1, seconds: config.reserve }
  for (let off = 0; off < assignment.length; off += writers) {
    const group = assignment.slice(off, off + writers)
    const ready = mark('reserve-group', { off, spent: { ...physical }, wall: { ...wall } })
    if (
      ready.time + 2 * config.reserve * 1000 > until ||
      arms.some((a) => path(rows, a, 0).used.tokens + writers * level.tokens > config.tokens)
    ) {
      stop = 'reserve'
      break
    }
    const order = group[0].order
    const results = both(() => [] as { record: ReturnType<typeof auditRepair>; at: number }[])
    for (const a of order) {
      const open = mark('open', { off, arm: a })
      assert(open.time + config.reserve * 1000 <= until)
      const jobs = group.map(({ c, index, prompts }) => {
        const slot: Slot = {
          role: 'relay',
          effort: config.effort,
          format: config.format,
          text: promptFor(c, a, true),
        }
        const request: Reservation = {
          campaign: id + '-' + index + '-' + a,
          scope,
          run: c.task.statementHash,
          at: 0,
          width: 1,
          caps: budget,
          runCaps: budget,
          perCallTokens: level.tokens,
          minSeconds: config.reserve,
          context: {
            index,
            arm: a,
            source: c.source,
            prompt: prompts[a],
            schema: schemaHash(config.format),
          },
        }
        launches.push(request.campaign)
        return { c, request, slot }
      })
      if (io)
        await three(jobs, async ({ c, request, slot }) => {
          const env = {
            ...io,
            acquireVerifier,
            before: () => {
              io.before()
              assert(db.now() + 1000 * config.reserve <= until, 'Live deadline')
            },
            assemble: a === 'targeted' ? (fragment: string) => insert(c, fragment) : undefined,
          }
          await dispatch(db, env, new Map(), c.task, [slot], request, panel)
        })
      const tips = []
      let latest = open.time
      for (const { c, request, slot } of jobs) {
        const events = db.events(request.campaign)
        const [r, s] = events
        assert(
          events.length === 2 &&
            r.kind === 'reserve' &&
            s.kind === 'settle' &&
            !s.halt &&
            s.ticket === r.digest &&
            s.run === request.run &&
            s.charges.length === 1 &&
            r.time >= open.time &&
            r.time + 1000 * config.reserve <= until &&
            s.time >= r.time &&
            s.time <= r.time + 1000 * config.reserve,
        )
        assert.deepEqual(r.request, request)
        expected.push(r.digest, s.digest)
        tips.push(s.digest)
        const record = auditRepair(
          observe,
          slot,
          c,
          a,
          s.charges[0] as Charge,
          r.time,
          s.time,
          windows,
          physical,
        )
        results[a].push({ record, at: wall[a] + s.time - open.time })
        latest = Math.max(latest, s.time)
      }
      const close = mark('close', { off, arm: a, tips, spent: { ...physical } })
      assert(close.time >= latest && close.time <= until)
      wall[a] += close.time - open.time
    }
    for (const [k, { c, index }] of group.entries()) {
      rows.push({
        index,
        target: c.task.statementHash,
        family: sha(c.task.family),
        phase: c.phase,
        first: order[0],
        results: both((a) => results[a][k].record),
        settledMs: both((a) => results[a][k].at),
      })
    }
    mark('paired', { off, wall: { ...wall }, digest: hash(rows) })
    io?.progress?.({
      pairs: rows.length,
      planned: cases.length,
      physical,
      wallMs: db.now() - start.time,
    })
    if (
      rows.length === 12 &&
      rows.length < cases.length &&
      (arms.every((a) => wall[a] >= cases.length * config.wallPerTask) ||
        arms.every((a) => path(rows, a, 0).verified === 0))
    ) {
      stop = 'closed'
      break
    }
  }
  const end = mark('end', { stop, completed: rows.length, physical })
  assert(end.time <= until && arms.every((a) => path(rows, a, 0).used.tokens <= config.tokens))
  const ids = new Set(expected),
    busy = new Set<string>()
  let peak = 0,
    last = 0
  for (const row of db.db.prepare('select campaign,body,hash from events order by seq').all()) {
    assert(ids.delete(String(row.hash)))
    const key = String(row.campaign),
      e = JSON.parse(String(row.body))
    assert(e.version === 1 && Number.isSafeInteger(e.time) && e.time >= last)
    last = e.time
    if (key === id) assert(!busy.size)
    else if (e.kind === 'reserve') {
      assert.equal(launches.shift(), key)
      busy.add(key)
      peak = Math.max(peak, busy.size)
    } else assert(e.kind === 'settle' && busy.delete(key))
  }
  assert(
    !ids.size &&
      !busy.size &&
      !launches.length &&
      peak <= writers &&
      physical.calls === 2 * rows.length,
  )
  windows.sort((x, y) => x.start - y.start || x.end - y.end)
  windows.forEach((w, i) => assert(!i || windows[i - 1].end <= w.start))
  return {
    tip: end.digest,
    scope,
    panel,
    stop,
    peak,
    physical,
    wallMs: end.time - start.time,
    pairs: rows,
    comparison: summarize(rows, cases.length, screenMs, wall, stop),
  }
}
