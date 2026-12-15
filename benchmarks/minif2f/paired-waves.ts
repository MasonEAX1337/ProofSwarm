import assert from 'node:assert/strict'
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
import type { Parent } from './targeted-panel.ts'
import { auditRepair, path } from './targeted-study.ts'

type Result = ReturnType<typeof auditRepair>
type WaveConfig = {
  id: string
  writers: 3
  minimum: number
  max: number
  seconds: number
  tokens: number
  reserve: number
  level: typeof study.levels.medium
  effort: 'medium'
  format: 'attempt'
}
export type WaveRow<A extends string, R extends Result> = {
  index: number
  target: string
  family: string
  phase: number
  first: A
  results: Record<A, R>
  settledMs: Record<A, number>
}
const methods =
  <A extends string>(arms: readonly [A, A]) =>
  <T>(f: (a: A) => T) =>
    Object.fromEntries(arms.map((a) => [a, f(a)])) as Record<A, T>
export function orderWaves<C extends Parent, A extends string>(
  cases: C[],
  config: WaveConfig,
  arms: readonly [A, A],
  prompt: (c: C, a: A) => string,
) {
  const { id, writers } = config
  const both = methods(arms)
  assert(arms[0] !== arms[1])
  assert(cases.length >= config.minimum && cases.length <= config.max && cases.length % 6 === 0)
  assert.equal(new Set(cases.map((c) => c.task.family)).size, cases.length)
  assert.equal(new Set(cases.map((c) => c.task.statementHash)).size, cases.length)
  const rank = (c: C) => sha(id + '|' + c.task.statementHash)
  return [...cases]
    .sort((a, b) => (rank(a) < rank(b) ? -1 : 1))
    .map((c, index) => {
      const wave = Math.floor(index / writers)
      const order: A[] = [...arms]
      if ((parseInt(sha(id + '|order|' + Math.floor(wave / 2))[0], 16) + wave) % 2) order.reverse()
      return { c, index, order, prompts: both((a) => sha(prompt(c, a))) }
    })
}

// One matched triple per method, all calls freshly reserved. The same
// driver replays every prompt, bill, check, time boundary and stop.
export async function waves<C extends Parent, A extends string, R extends Result>(
  db: BudgetLedger,
  cases: C[],
  scope: string,
  panel: string,
  screenMs: number,
  io: Environment | undefined,
  options: {
    config: WaveConfig
    includeSetup?: boolean
    arms: readonly [A, A]
    prompt: (c: C, a: A) => string
    assemble?: (c: C, a: A) => Environment['assemble']
    annotate: (c: C, a: A, bill: Charge, record: Result) => R
    early: (rows: WaveRow<A, R>[], wall: Record<A, number>) => string | null
  },
) {
  const { config, arms, prompt, assemble, annotate, early } = options
  const { id, writers, level } = config
  const both = methods(arms)
  const assignment = orderWaves(cases, config, arms, prompt)
  const observe = observations(panel)
  const acquireVerifier = serialVerifier()
  const physical = cost()
  const rows: WaveRow<A, R>[] = []
  const wall = both((a) => (a === arms[0] ? screenMs : 0))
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
  const until = start.time + config.seconds * 1000 - (options.includeSetup ? screenMs : 0)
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
    const results = both(() => [] as { record: R; at: number }[])
    for (const a of order) {
      const open = mark('open', { off, arm: a })
      assert(open.time + config.reserve * 1000 <= until)
      const jobs = group.map(({ c, index, prompts }) => {
        const slot: Slot = {
          role: 'relay',
          effort: config.effort,
          format: config.format,
          text: prompt(c, a),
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
            assemble: assemble?.(c, a),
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
          assemble?.(c, a) ? 'targeted' : 'whole',
          s.charges[0] as Charge,
          r.time,
          s.time,
          windows,
          physical,
        )
        results[a].push({
          record: annotate(c, a, s.charges[0] as Charge, record),
          at: wall[a] + s.time - open.time,
        })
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
    if (rows.length < cases.length) {
      const halt = early(rows, wall)
      if (halt) {
        stop = halt
        break
      }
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
    wall,
  }
}
