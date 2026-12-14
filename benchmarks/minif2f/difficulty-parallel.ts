// Single transition at the feasibility boundary. The sealed prefix stays
// read-only. Each independent family keeps a serial, single-reservation
// journal. A coordinator holds worst-case capacity until a family settles.
import assert from 'node:assert/strict'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { memoryReceipt } from '../../server/mathlib.ts'
import type { Task } from './panel.ts'
import {
  cost,
  dispatch,
  observations,
  type Charge,
  type Environment,
  type Writer,
} from './budget-study.ts'
import type { Effort } from './threads.ts'
import { verdict } from './third-evidence.ts'
import { readCharges, type Recovery } from './difficulty-recovery.ts'
import { budget, canStart, protocol, screenFamily, auditScreen } from './difficulty-study.ts'
import { design, decide, report, sumCost, type Family, type Stop } from './difficulty-evidence.ts'

export const schedule = {
  lanes: 3,
  after: design.viability,
  through: design.initial,
  verifiers: 1,
  extensionLanes: 1,
} as const
const controller = protocol.campaign + '-coordinator'
const journal = (index: number) => controller + '-' + index
type Events = ReturnType<BudgetLedger['events']>
type Clock = ReturnType<typeof cost>
type Finished = { index: number; row: Family; charge: Clock; tip: string }
export type Continuation = {
  prefix: Events
  scope: string
  panel: string
  seal: string
  recovery?: Recovery
  quarantine?: Recovery
}
export function serialVerifier() {
  let queue = Promise.resolve()
  return async () => {
    const ahead = queue
    let release!: () => void
    queue = new Promise<void>((resolve) => {
      release = resolve
    })
    await ahead
    return release
  }
}
export async function checkpoint(
  tasks: Task[],
  prefix: Events,
  scope: string,
  panel: string,
  observe = observations(panel),
) {
  const start = await auditScreen(tasks, prefix, scope, panel, false, { observe })
  assert.equal(start.offers, schedule.after)
  return start
}

type Window = { queued: number; start: number; end: number }
async function replayOne(
  tasks: Task[],
  index: number,
  events: Events,
  seal: string,
  observe: ReturnType<typeof observations>,
  opened: number,
  closed: number,
  windows: Window[],
  memory: Set<string>,
  recovery?: Recovery,
  extend?: Parameters<typeof screenFamily>[3],
  getTip?: () => string,
): Promise<Finished> {
  const charge = cost()
  const id = journal(index)
  const start = events[0].time
  assert(start >= opened && events.at(-1)!.time <= closed)
  const limit = budget(index)
  assert(
    events.every((e, i) => Number.isSafeInteger(e.time) && (!i || e.time >= events[i - 1].time)),
  )
  let i = 0
  const row = await screenFamily(
    tasks[index],
    index,
    seal,
    {
      mark(detail) {
        if (extend && i === events.length) return extend.mark(detail)
        const e = events[i++]
        assert(e?.kind === 'decision' && e.run === 'screen')
        assert.deepEqual(e.detail, detail)
      },
      async execute(_t, slots, r) {
        if (extend && i === events.length) {
          assert(
            ['control', 'review'].includes(String(r.context.step)) &&
              slots.every((s) => s.role === 'relay'),
          )
          return extend.execute(_t, slots, r)
        }
        const a = events[i++],
          b = events[i++]
        assert(
          a?.kind === 'reserve' &&
            b?.kind === 'settle' &&
            b.ticket === a.digest &&
            b.run === r.run &&
            !b.halt,
        )
        assert.deepEqual(a.request, r)
        assert(b.charges.length === slots.length && charge.calls + r.width <= limit.calls)
        assert(charge.tokens + r.width * r.perCallTokens <= limit.tokens)
        assert(Math.max(a.time + r.minSeconds * 1000, b.time) <= start + limit.seconds * 1000)
        for (const c of b.charges as Charge[]) {
          const e = c.evidence
          assert(Number.isSafeInteger(e.generationMs) && Number.isSafeInteger(e.checkMs))
          assert(e.generationMs + e.checkMs <= b.time - a.time)
          if (e.proof) {
            const win = e.verifierSlot
            assert(win && Object.values(win).every(Number.isSafeInteger))
            assert(
              a.time + e.generationMs <= win.queued && win.queued <= win.start && win.end <= b.time,
            )
            assert(win.end - win.start === e.checkMs)
            windows.push(win)
          } else assert(!e.verifierSlot && e.checkMs === 0)
          if (e.memory) {
            assert(!memory.has(e.memory.name))
            memory.add(e.memory.name)
            assert.deepEqual(
              memoryReceipt(e.memory.name, e.memory.events, a.time, b.time),
              e.memory,
            )
          }
        }
        return readCharges(b, recovery)
      },
    },
    observe,
    charge,
    id,
    recovery?.anchor.unavailable?.includes(index),
  )
  assert.equal(i, events.length)
  return { index, row, charge, tip: getTip?.() ?? events.at(-1)!.digest }
}

async function coordinate(tasks: Task[], db: BudgetLedger, plan: Continuation, io?: Environment) {
  const { scope, panel, prefix, seal, recovery, quarantine } = plan
  const observe = observations(panel)
  const before = await checkpoint(tasks, prefix, scope, panel, observe)
  const origin = prefix[0].time
  const records = db.events(controller)
  const count = recovery?.anchor.counts[controller] ?? 0
  const archived = quarantine?.anchor.counts[controller] ?? count
  let isolated = false,
    secondPause = 0
  if (quarantine)
    assert(recovery && archived > count && quarantine.anchor.unavailable?.length === 2)
  if (io) {
    assert.equal(
      db.db.prepare('SELECT COUNT(*) as n FROM events').get()!.n,
      quarantine?.anchor.count ?? recovery?.anchor.count ?? 0,
      'Single use',
    )
    assert.equal(records.length, archived)
    io.before()
  }
  let restored = false
  const reading = () => !io || cursor < archived
  const windows: Window[] = []
  const memory = new Set<string>()
  for (const e of prefix)
    if (e.kind === 'settle')
      for (const c of e.charges as Charge[]) {
        assert(!c.evidence.verifierSlot)
        if (c.evidence.memory) memory.add(c.evidence.memory.name)
      }
  let cursor = 0,
    last = prefix.at(-1)!.time,
    tip = ''
  const now = () => (reading() ? records[cursor].time : db.now())
  function emit(run: string, detail: Record<string, unknown>) {
    if (!reading()) {
      tip = db.record(controller, run, detail)
      last = db.events(controller).at(-1)!.time
    } else {
      const e = records[cursor++]
      assert(e?.kind === 'decision' && e.run === run && e.time >= last)
      assert.deepEqual(e.detail, detail)
      last = e.time
      tip = e.digest
    }
    assert(last >= origin && last <= origin + protocol.caps.seconds * 1000)
  }
  emit('start', {
    seal,
    scope,
    panel,
    schedule,
    origin,
    anchor: before.tip,
    physical: before.physical,
  })
  const began = last
  let holdMs = 0
  const active = new Map<number, number>()
  const running = new Map<number, Promise<Finished | { error: unknown }>>()
  const rows = before.rows.slice()
  let next = rows.length,
    spent = before.physical,
    complete = next,
    stop: Stop | null = null
  let failed = false,
    peak = 0
  const acquireVerifier = serialVerifier()
  async function execute(index: number): Promise<Finished> {
    assert(io)
    const id = journal(index)
    const writers = new Map<Effort, Writer>()
    const charge = cost()
    const local = {
      ...io,
      acquireVerifier,
      before() {
        assert(!failed, 'Another family halted')
        io.before()
      },
    }
    try {
      if (recovery?.anchor.counts[id]) {
        const prior = db.events(id)
        assert.equal(prior.length, recovery.anchor.counts[id])
        return await replayOne(
          tasks,
          index,
          prior,
          seal,
          observe,
          active.get(index)!,
          recovery.anchor.last,
          windows,
          memory,
          recovery,
          {
            mark: (detail) => db.record(id, 'screen', detail),
            execute: (t, slots, r) => dispatch(db, local, writers, t, slots, r, panel),
          },
          () => db.events(id).at(-1)!.digest,
        )
      }
      const row = await screenFamily(
        tasks[index],
        index,
        seal,
        {
          mark: (detail) => db.record(id, 'screen', detail),
          execute: (t, slots, r) => dispatch(db, local, writers, t, slots, r, panel),
        },
        observe,
        charge,
        id,
      )
      return { index, row, charge, tip: db.events(id).at(-1)!.digest }
    } finally {
      for (const w of writers.values()) w.close()
    }
  }
  function fits() {
    const left = {
      calls: protocol.caps.calls - spent.calls,
      tokens: protocol.caps.tokens - spent.tokens,
      seconds: protocol.caps.seconds - (now() - origin) / 1000,
    }
    for (const index of active.keys()) {
      left.calls -= budget(index).calls
      left.tokens -= budget(index).tokens
    }
    return canStart(next, left)
  }
  function launch(index: number) {
    running.set(
      index,
      execute(index).catch((error) => {
        failed = true
        return { error }
      }),
    )
  }
  try {
    while (!stop) {
      const parallel = complete < schedule.through
      const width = parallel ? schedule.lanes : schedule.extensionLanes
      const boundary = parallel ? schedule.through : tasks.length
      while (!failed && active.size < width && next < boundary && fits()) {
        const historical = reading()
        const index = next++
        emit('admit', { index, target: tasks[index].statementHash, hold: budget(index) })
        active.set(index, last)
        peak = Math.max(peak, active.size)
        if (!historical) launch(index)
        if (recovery && cursor === count && !restored) break
      }
      if (recovery && cursor === count && !restored) {
        assert(active.size === schedule.lanes)
        assert([...active.keys()].every((i) => recovery.anchor.counts[journal(i)]))
        emit('resume', {
          seal: recovery.seal,
          archive: recovery.anchor.order,
          matched: recovery.anchor.matched,
          diagnosticMs: recovery.anchor.diagnosticMs,
        })
        assert(last >= recovery.anchor.earliest)
        holdMs = last - recovery.anchor.last
        restored = true
        if (!reading()) for (const index of active.keys()) launch(index)
      }
      if (quarantine && cursor === archived && !isolated) {
        assert(restored && active.size === schedule.lanes && running.size === 0)
        emit('quarantine', {
          seal: quarantine.seal,
          archive: quarantine.anchor.order,
          matched: quarantine.anchor.matched,
          unavailable: quarantine.anchor.unavailable,
          diagnosticMs: quarantine.anchor.diagnosticMs,
        })
        assert(last >= quarantine.anchor.earliest)
        secondPause = last - quarantine.anchor.last
        for (const [index, opened] of active) {
          const entries = db.events(journal(index))
          assert.equal(entries.length, quarantine.anchor.counts[journal(index)])
          const done = await replayOne(
            tasks,
            index,
            entries,
            seal,
            observe,
            opened,
            quarantine.anchor.last,
            windows,
            memory,
            quarantine,
          )
          assert(done.row.interruption || done.row.second?.status === 'declaration_limit')
          rows[index] = done.row
          complete++
          spent = sumCost([spent, done.charge])
          emit('settled', { index, charge: done.charge, tip: done.tip })
        }
        active.clear()
        isolated = true
        assert(complete < schedule.through && rows.length === complete)
        continue
      }
      if (!active.size) {
        stop = 'reserve'
        break
      }
      let done: Finished
      if (!reading()) {
        const value = await Promise.race(running.values())
        if ('error' in value) throw value.error
        done = value
      } else {
        const e = records[cursor]
        assert(e?.kind === 'decision' && e.run === 'settled')
        const index = Number(e.detail.index)
        assert(active.has(index))
        done = await replayOne(
          tasks,
          index,
          db.events(journal(index)),
          seal,
          observe,
          active.get(index)!,
          e.time,
          windows,
          memory,
          recovery,
        )
      }
      const { index, row, charge } = done
      assert(active.delete(index))
      running.delete(index)
      assert.equal(rows[index], undefined)
      rows[index] = row
      complete++
      spent = sumCost([spent, charge])
      assert(spent.calls <= protocol.caps.calls && spent.tokens <= protocol.caps.tokens)
      emit('settled', { index, charge, tip: done.tip })
      if (complete >= schedule.through) {
        assert(!active.size && rows.length === complete)
        stop = decide(rows)
      }
      if ((!recovery || restored) && (!quarantine || isolated))
        io?.progress?.({
          n: complete,
          finished: index + 1,
          inFlight: active.size,
          firstVerdicts: rows.filter((r) => verdict(r.first)).length,
          pairs: rows.filter((r) => r.pair).length,
          physical: spent,
          stop,
        })
    }
  } finally {
    failed = true
    await Promise.allSettled(running.values())
  }
  assert(
    !active.size &&
      complete === rows.length &&
      (!recovery || restored) &&
      (!quarantine || isolated),
  )
  const answer = report(rows, stop)
  assert.deepEqual(answer.physical, spent)
  emit('end', answer)
  if (!io) {
    assert.equal(cursor, records.length)
    const expected = [
      controller,
      ...tasks.slice(schedule.after, complete).map((_, j) => journal(j + schedule.after)),
    ]
    const got = db.db
      .prepare('SELECT DISTINCT campaign FROM events')
      .all()
      .map((e) => String(e.campaign))
    assert.deepEqual(got.sort(), expected.sort())
    windows.sort((a, b) => a.start - b.start || a.end - b.end)
    assert(
      windows.every((x, i) => i === 0 || x.start >= windows[i - 1].end),
      'Overlapping Lean checks',
    )
  }
  return {
    ...answer,
    tip,
    wallMs: last - origin,
    prefixTip: before.tip,
    schedule,
    seal,
    peak,
    liveParallelMs: last - began - holdMs - secondPause,
    ...(quarantine
      ? {
          quarantine: {
            seal: quarantine.seal,
            holdMs: secondPause,
            diagnosticMs: quarantine.anchor.diagnosticMs,
          },
        }
      : {}),
    ...(recovery
      ? { recovery: { seal: recovery.seal, holdMs, diagnosticMs: recovery.anchor.diagnosticMs } }
      : {}),
    pauseMs: began - prefix.at(-1)!.time,
    queueMs: windows.reduce((n, x) => n + x.start - x.queued, 0),
  }
}
export const runParallel = async (
  tasks: Task[],
  db: BudgetLedger,
  plan: Continuation,
  io: Environment,
) => (await coordinate(tasks, db, plan, io)).tip
export const auditParallel = (tasks: Task[], db: BudgetLedger, plan: Continuation) =>
  coordinate(tasks, db, plan)
