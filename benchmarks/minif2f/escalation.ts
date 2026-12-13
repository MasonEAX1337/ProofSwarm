import assert from 'node:assert/strict'
import { BudgetLedger, type Reservation } from '../../server/forecast/ledger.ts'
import { memoryReceipt } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { prompt } from './comparison.ts'
import { type Task } from './panel.ts'
import { examBand } from './escalation-panel.ts'
import {
  design,
  policies,
  decision,
  describe,
  type Policy,
  type Row,
} from './escalation-evidence.ts'
import {
  study,
  add,
  cost,
  dispatch,
  feedbackPacket,
  observations,
  type Charge,
  type Environment,
  type Receipt,
  type Slot,
  type Writer,
} from './budget-study.ts'
import type { Effort } from './threads.ts'

export const experiment = {
  campaign: 'putnam-medium-first-1',
  model: study.model,
  levels: study.levels,
  checkerMs: study.checkerMs,
  reasoningRatio: study.reasoningRatio,
  caps: { calls: 384, tokens: 5600000, seconds: 43200 },
  // The ledger holds the largest per-call limit for the entire concurrent wave.
  family: {
    calls: 4,
    tokens: study.levels.medium.tokens + 3 * study.levels.xhigh.tokens,
    seconds: 2700,
  },
  repairSeconds: 1800,
  design,
  policies,
} as const
const { campaign, caps, family } = experiment
type Events = ReturnType<BudgetLedger['events']>
function canStart(left: { tokens: number; calls: number; seconds: number }) {
  return (
    left.calls >= family.calls && left.tokens >= family.tokens && left.seconds >= family.seconds
  )
}
function plan(tasks: Task[], scope: string, panel: string) {
  assert(tasks.length === design.final && new Set(tasks.map((t) => t.family)).size === tasks.length)
  assert(new Set(tasks.map((t) => t.statementHash)).size === tasks.length)
  return {
    scope,
    panel,
    experiment,
    targets: tasks.map((t, i) => {
      assert(t.split === 'Valid' && t.opens && !t.induction)
      if (i % 2) assert.notEqual(examBand(t), examBand(tasks[i - 1]))
      return {
        target: t.statementHash,
        family: sha(t.family),
        band: examBand(t),
        first: sha(prompt({ task: t, role: 'probe' })),
      }
    }),
  }
}
const policy = (s: Slot): Policy =>
  s.effort === 'xhigh' ? 'escalate' : s.role === 'stay' ? 'stay' : 'relay'
function offers(task: Task, parent?: Receipt): Slot[] {
  if (!parent) return [{ effort: 'medium', role: 'probe', text: prompt({ task, role: 'probe' }) }]
  const text = feedbackPacket(task, parent)
  const slots: Slot[] = [
    { effort: 'medium', role: 'stay', text },
    { effort: 'medium', role: 'relay', text },
    { effort: 'xhigh', role: 'relay', text },
  ]
  const order = (s: Slot) => sha([campaign, task.statementHash, policy(s)].join('|'))
  return slots.sort((a, b) => (order(a) < order(b) ? -1 : 1))
}
function reserve(task: Task, index: number, scope: string, slots: Slot[]): Reservation {
  const first = slots.length === 1
  return {
    campaign,
    run: task.statementHash,
    scope,
    at: first ? 0 : 1,
    caps,
    runCaps: family,
    width: slots.length,
    perCallTokens: study.levels[first ? 'medium' : 'xhigh'].tokens,
    minSeconds: first ? family.seconds : experiment.repairSeconds,
    context: {
      index,
      slots: slots.map(({ effort, role, text }) => ({ effort, role, prompt: sha(text) })),
    },
  }
}
async function drive(
  tasks: Task[],
  scope: string,
  panel: string,
  admit: (t: Task) => boolean,
  execute: (task: Task, slots: Slot[], request: Reservation) => Promise<Charge[]>,
  progress?: Environment['progress'],
) {
  const observe = observations(panel)
  const rows: Row[] = [],
    looks: ReturnType<typeof decision>[] = []
  const physical = cost(),
    screen = cost()
  const costs = { stay: cost(), relay: cost(), escalate: cost() }
  let stop: NonNullable<ReturnType<typeof decision>['stop']> | 'reserve' = 'reserve'
  for (const [index, t] of tasks.entries()) {
    if (!admit(t)) break
    const wave = async (parent?: Receipt) => {
      const slots = offers(t, parent)
      const charges = await execute(t, slots, reserve(t, index, scope, slots))
      assert.equal(slots.length, charges.length)
      return slots.map((s, j) => {
        const { item, e } = observe(s, t, charges[j], parent)
        add(physical, e)
        if (s.role === 'probe') {
          add(screen, e)
          for (const k of policies) add(costs[k], e)
        } else add(costs[policy(s)], e)
        return { s, status: item.status, e }
      })
    }
    const [probe] = await wave()
    const row: Row = {
      target: t.statementHash,
      band: examBand(t),
      probe: probe.status,
      repairs: null,
    }
    if (probe.status === 'rejected') {
      const repairs = await wave(probe.e)
      row.repairs = Object.fromEntries(repairs.map((x) => [policy(x.s), x.status])) as NonNullable<
        Row['repairs']
      >
      assert.equal(Object.keys(row.repairs).length, 3)
    }
    rows.push(row)
    const d = decision(rows)
    if (d.test || d.power !== null) looks.push(d)
    const { n, direct, triggers } = describe(rows)
    progress?.({ n, direct, triggers, physical, stop: d.stop })
    if (d.stop) {
      stop = d.stop
      break
    }
  }
  const medium = costs.relay.reasoning - screen.reasoning
  const ratio = medium ? (costs.escalate.reasoning - screen.reasoning) / medium : null
  const all = describe(rows),
    early = describe(rows.filter((r) => r.band === 'early')),
    late = describe(rows.filter((r) => r.band === 'late'))
  const robust =
    stop === 'boundary' &&
    (all.primary.gain ?? 0) >= design.minimum &&
    early.primary.net >= 0 &&
    late.primary.net >= 0 &&
    all.primary.cleanWins > all.primary.cleanLosses &&
    ratio !== null &&
    ratio >= study.reasoningRatio
  return {
    stop,
    looks,
    all,
    early,
    late,
    physical,
    screen,
    costs,
    repairReasoningRatio: ratio,
    robust,
    rows,
  }
}
export async function conduct(
  tasks: Task[],
  db: BudgetLedger,
  scope: string,
  panel: string,
  io: Environment,
) {
  const detail = plan(tasks, scope, panel)
  assert.equal(db.events(campaign).length, 0, 'Single use')
  io.before()
  db.record(campaign, 'start', detail)
  const workers = new Map<Effort, Writer>()
  function clear() {
    for (const w of workers.values()) w.close()
    workers.clear()
  }
  try {
    const report = await drive(
      tasks,
      scope,
      panel,
      (t) => {
        clear()
        return canStart(db.available(campaign, t.statementHash, caps, caps))
      },
      (t, s, r) => dispatch(db, io, workers, t, s, r, panel),
      io.progress,
    )
    clear()
    return db.record(campaign, 'end', report)
  } finally {
    clear()
  }
}

// Reconstruct every opportunity and every charge in order. The completed
// report is checked last. No decision or verdict comes from the saved totals.
export async function audit(tasks: Task[], events: Events, scope: string, panel: string) {
  const first = events[0],
    end = events.at(-1)
  assert(
    first?.kind === 'decision' &&
      first.run === 'start' &&
      end?.kind === 'decision' &&
      end.run === 'end',
    'Incomplete study',
  )
  assert.deepEqual(first.detail, plan(tasks, scope, panel))
  let calls = 0,
    tokens = 0,
    i = 1,
    start = 0
  const left = (time: number) => ({
    calls: caps.calls - calls,
    tokens: caps.tokens - tokens,
    seconds: caps.seconds - (time - first.time) / 1000,
  })
  const seen = new Set<string>()
  const report = await drive(
    tasks,
    scope,
    panel,
    () => {
      start = events[i].time
      return canStart(left(start))
    },
    async (_t, _s, request) => {
      const a = events[i++],
        b = events[i++]
      assert(
        a.kind === 'reserve' &&
          b.kind === 'settle' &&
          !b.halt &&
          b.ticket === a.digest &&
          b.run === request.run,
      )
      assert.deepEqual(a.request, request)
      const balance = left(a.time)
      assert(
        a.time >= events[i - 3].time && b.time >= a.time && b.time <= start + family.seconds * 1000,
      )
      assert(
        balance.calls >= request.width && balance.tokens >= request.width * request.perCallTokens,
      )
      assert(
        balance.seconds >= request.minSeconds &&
          start + family.seconds * 1000 >= a.time + request.minSeconds * 1000,
      )
      for (const bill of b.charges as Charge[]) {
        const e = bill.evidence
        assert(
          bill.tokens && Number.isSafeInteger(e.generationMs) && Number.isSafeInteger(e.checkMs),
        )
        assert(e.generationMs + e.checkMs <= b.time - a.time)
        if (e.memory) {
          assert(!seen.has(e.memory.name))
          seen.add(e.memory.name)
          assert.deepEqual(memoryReceipt(e.memory.name, e.memory.events, a.time, b.time), e.memory)
        }
        calls++
        tokens += bill.tokens
      }
      return b.charges as Charge[]
    },
  )
  assert.equal(i, events.length - 1)
  assert.deepEqual(report, end.detail)
  assert.equal(report.physical.calls, calls)
  assert.equal(report.physical.tokens, tokens)
  const budget = left(end.time)
  assert(
    budget.tokens >= 0 &&
      budget.calls >= 0 &&
      budget.seconds >= 0 &&
      end.time >= events[i - 1].time,
  )
  return { ...report, tip: end.digest, wallMs: end.time - first.time }
}
