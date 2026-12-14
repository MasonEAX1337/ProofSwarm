import assert from 'node:assert/strict'
import { BudgetLedger, type Reservation } from '../../server/forecast/ledger.ts'
import { memoryReceipt } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { type Task } from './panel.ts'
import { prompt } from './comparison.ts'
import { integrityIssue, type Effort } from './threads.ts'
import { resolveLimit, type Amendment } from './third-recovery.ts'
import { examBand } from './escalation-panel.ts'
import { submissionText, checkSubmission, schemaHash } from './submissions.ts'
import {
  study,
  cost,
  add,
  dispatch,
  observations,
  type Environment,
  type Slot,
  type Writer,
  type Charge,
  type Receipt,
} from './budget-study.ts'
import {
  rules,
  policies,
  needControl,
  solved,
  summary,
  decision,
  conclude,
  type Policy,
  type Stop,
  type Case,
  type Result,
} from './third-evidence.ts'

export const protocol = {
  campaign: 'third-attempt-v1',
  model: study.model,
  level: study.levels,
  checkerMs: study.checkerMs,
  caps: { calls: 440, tokens: 5800000, seconds: 43200 },
  family: { calls: 5, tokens: 220000, seconds: 3600 },
  minSeconds: [3600, 2450, 1560],
  rules,
  prefixCaps: { tokens: 2500000, activeMs: 10800000 },
  handoff: 'first rejection only',
  schemas: { original: schemaHash('original'), attempt: schemaHash('attempt') },
} as const
const { campaign, caps, family } = protocol
type Step = 0 | 1 | 2
type Events = ReturnType<BudgetLedger['events']>
type ExactSlot = Slot & { format: 'original' | 'attempt' }
type Execute = (t: Task, slots: ExactSlot[], request: Reservation) => Promise<Charge[]>
export function thirdPrompt(t: Task, first?: Receipt) {
  return submissionText(t, first, true)
}
function offers(t: Task, control: boolean, step: Step, first?: Receipt) {
  const text = thirdPrompt(t, first)
  let slots: ExactSlot[]
  if (step === 0) {
    slots = [{ format: 'attempt', effort: 'medium', role: 'probe', text }]
    // An independent original-format call is an assay only. It neither
    // triggers a repair nor contributes a proof to any evaluated policy.
    if (control)
      slots.push({
        format: 'original',
        effort: 'medium',
        role: 'relay',
        text: prompt({ task: t, role: 'probe' }),
      })
  } else {
    assert(first)
    slots =
      step === 1
        ? [{ format: 'attempt', effort: 'medium', role: 'stay', text }]
        : [
            { format: 'attempt', effort: 'medium', role: 'relay', text },
            { format: 'attempt', effort: 'xhigh', role: 'relay', text },
          ]
  }
  if (parseInt(sha([campaign, t.statementHash, step].join('|'))[0], 16) % 2) slots.reverse()
  return slots
}
function reserve(
  t: Task,
  index: number,
  control: boolean,
  step: Step,
  scope: string,
  slots: ExactSlot[],
): Reservation {
  return {
    campaign,
    caps,
    runCaps: family,
    scope,
    run: t.statementHash,
    at: step + (step > 0 && control ? 1 : 0),
    width: slots.length,
    perCallTokens: Math.max(...slots.map((s) => study.levels[s.effort].tokens)),
    minSeconds: protocol.minSeconds[step],
    context: {
      index,
      step,
      slots: slots.map(({ text, ...s }) => ({
        ...s,
        prompt: sha(text),
        schema: protocol.schemas[s.format],
      })),
    },
  }
}
function canStart(control: boolean, left: { calls: number; tokens: number; seconds: number }) {
  return (
    left.calls >= (control ? 5 : 4) &&
    left.tokens >= (control ? 220000 : 190000) &&
    left.seconds >= family.seconds
  )
}
function initial(tasks: Task[], scope: string, panel: string) {
  assert(
    tasks.length === rules.offers &&
      new Set(tasks.map((t) => t.statementHash)).size === tasks.length,
  )
  assert.equal(new Set(tasks.map((t) => t.family)).size, tasks.length)
  return {
    scope,
    panel,
    protocol,
    targets: tasks.map((t, i) => {
      assert(t.split === 'Valid' && t.opens && !t.induction)
      if (i % 5 === 0)
        assert.equal(tasks.slice(i, i + 5).filter((q) => examBand(q) === 'early').length, 2)
      return {
        target: t.statementHash,
        family: sha(t.family),
        band: examBand(t),
        potentialFirst: reserve(t, i, i < rules.control, 0, scope, offers(t, i < rules.control, 0))
          .context,
      }
    }),
  }
}
const blank = () => ({ continue: cost(), medium: cost(), xhigh: cost() })
type Charges = ReturnType<typeof blank>
export function comparePrefixes(rows: Case[], charges: Charges[], totals: Charges) {
  assert.equal(rows.length, charges.length)
  function compare(
    unit: 'tokens' | 'activeMs',
    limit = Math.min(...policies.map((p) => totals[p][unit])),
  ) {
    function take(p: Policy) {
      let spent = 0,
        reached = 0,
        verified = 0
      for (const [i, c] of charges.entries()) {
        if (spent + c[p][unit] > limit) break
        spent += c[p][unit]
        reached++
        if (solved(rows[i], p)) verified++
      }
      return { spent, reached, verified }
    }
    return {
      limit,
      offered: rows.length,
      continue: take('continue'),
      medium: take('medium'),
      xhigh: take('xhigh'),
    }
  }
  return {
    tokens: compare('tokens'),
    activeMs: compare('activeMs'),
    fixed: {
      tokens: compare('tokens', protocol.prefixCaps.tokens),
      activeMs: compare('activeMs', protocol.prefixCaps.activeMs),
    },
  }
}

async function drive(
  tasks: Task[],
  scope: string,
  panel: string,
  admit: (t: Task, paired: boolean) => boolean,
  execute: Execute,
  progress?: Environment['progress'],
) {
  const observe = observations(panel)
  const rows: Case[] = [],
    charges: Charges[] = []
  const physical = cost(),
    control = cost(),
    totals = blank()
  let stop: Stop = 'reserve',
    conditional: number | null = null
  for (const [i, t] of tasks.entries()) {
    const paired = needControl(rows)
    if (!admit(t, paired)) break
    const local = blank()
    const wave = async (step: Step, first?: Receipt) => {
      const slots = offers(t, paired, step, first)
      const bills = await execute(t, slots, reserve(t, i, paired, step, scope, slots))
      assert.equal(bills.length, slots.length)
      return slots.map((s, j) => {
        const { e, item } = observe(s, t, bills[j], first)
        const result: Result = { status: item.status, issue: checkSubmission(e) }
        assert.equal(result.status === 'invalid', !!result.issue)
        add(physical, e)
        if (s.format === 'original') add(control, e)
        else
          for (const k of policies)
            if (step !== 2 || k === s.effort) {
              add(local[k], e)
              add(totals[k], e)
            }
        return { result, s, e }
      })
    }
    const start = await wave(0)
    const first = start.find((x) => x.s.format === 'attempt')!
    const row: Case = {
      target: t.statementHash,
      band: examBand(t),
      first: first.result,
      original: start.find((x) => x.s.format === 'original')?.result ?? null,
      second: null,
      third: null,
    }
    if (first.result.status === 'rejected') {
      const [second] = await wave(1, first.e)
      row.second = second.result
      if (second.result.status === 'rejected') {
        // Deliberately freeze the information set from the earlier sequence
        // replay. Do not leak the intervening response to either fresh reviewer.
        const third = await wave(2, first.e)
        row.third = {
          medium: third.find((x) => x.s.effort === 'medium')!.result,
          xhigh: third.find((x) => x.s.effort === 'xhigh')!.result,
        }
      }
    }
    rows.push(row)
    charges.push(local)
    const d = decision(rows)
    if (d.chance !== null) conditional = d.chance
    const { offered, firstVerdicts, direct, second, headToHead } = summary(rows)
    progress?.({
      n: offered,
      firstVerdicts,
      direct,
      second,
      third: headToHead.n,
      physical,
      stop: d.stop,
    })
    if (d.stop) {
      stop = d.stop
      break
    }
  }
  for (const key of Object.keys(physical) as (keyof typeof physical)[])
    assert.equal(
      physical[key],
      control[key] + totals.medium[key] + totals.xhigh[key] - totals.continue[key],
    )
  const mr = totals.medium.reasoning - totals.continue.reasoning
  const ratio = mr ? (totals.xhigh.reasoning - totals.continue.reasoning) / mr : null
  return {
    ...conclude(rows, stop, ratio),
    conditional,
    physical,
    control,
    totals,
    prefixes: comparePrefixes(rows, charges, totals),
    rows,
  }
}

export async function runThird(
  tasks: Task[],
  db: BudgetLedger,
  scope: string,
  panel: string,
  io: Environment,
  amendment?: Amendment,
) {
  const detail = initial(tasks, scope, panel)
  const history = db.events(campaign)
  assert.equal(history.length, amendment?.entries ?? 0, 'Single use')
  io.before()
  const opening = amendment && (await reviewOpening(tasks, history, scope, panel, amendment))
  let cursor = 1
  if (opening) {
    assert(db.now() >= opening.detail.lastCheck)
    db.record(campaign, 'output_limit', opening.detail)
  } else db.record(campaign, 'start', detail)
  const writers = new Map<Effort, Writer>()
  function clear() {
    for (const w of writers.values()) w.close()
    writers.clear()
  }
  try {
    const report = await drive(
      tasks,
      scope,
      panel,
      (t, paired) => {
        clear()
        if (opening && cursor < history.length) return true
        return canStart(paired, db.available(campaign, t.statementHash, caps, caps))
      },
      async (t, slots, r) => {
        if (opening && cursor < history.length) {
          const a = history[cursor++],
            b = history[cursor++]
          assert(a.kind === 'reserve' && b.kind === 'settle')
          assert.deepEqual(a.request, r)
          return cursor === history.length ? opening.charges : (b.charges as Charge[])
        }
        return dispatch(db, io, writers, t, slots, r, panel)
      },
      (event) => {
        if (!opening || Number((event as { n: number }).n) > opening.detail.used)
          io.progress?.(event)
      },
    )
    clear()
    return db.record(campaign, 'end', report)
  } finally {
    clear()
  }
}
export async function reviewOpening(
  tasks: Task[],
  events: Events,
  scope: string,
  panel: string,
  amendment: Amendment,
) {
  assert.equal(events.length, amendment.entries)
  const opening = resolveLimit(tasks, events, panel, amendment)
  const prefix = await replayThird(tasks, events, scope, panel, opening, true)
  assert.equal(prefix.rows.length, opening.detail.used)
  assert.equal(prefix.stop, 'reserve')
  return opening
}

export async function auditThird(
  tasks: Task[],
  events: Events,
  scope: string,
  panel: string,
  amendment?: Amendment,
) {
  const { journal, opening } = await reviewedJournal(tasks, events, scope, panel, amendment)
  return replayThird(tasks, journal, scope, panel, opening)
}
async function reviewedJournal(
  tasks: Task[],
  events: Events,
  scope: string,
  panel: string,
  amendment?: Amendment,
) {
  if (!amendment) return { journal: events, opening: undefined }
  const opening = await reviewOpening(
    tasks,
    events.slice(0, amendment.entries),
    scope,
    panel,
    amendment,
  )
  const resolution = events[amendment.entries]
  assert(
    resolution?.kind === 'decision' &&
      resolution.run === 'output_limit' &&
      resolution.time >= opening.detail.lastCheck,
  )
  assert.deepEqual(resolution.detail, opening.detail)
  assert(events[amendment.entries + 1].time >= resolution.time)
  const journal = events.filter((e) => e !== resolution)
  return { journal, opening }
}
async function replayThird(
  tasks: Task[],
  events: Events,
  scope: string,
  panel: string,
  opening?: ReturnType<typeof resolveLimit>,
  prefix = false,
) {
  const first = events[0],
    end = events.at(-1)
  assert(first?.kind === 'decision' && first.run === 'start' && end, 'Incomplete experiment')
  if (!prefix) assert(end.kind === 'decision' && end.run === 'end', 'Incomplete experiment')
  assert.deepEqual(first.detail, initial(tasks, scope, panel))
  let i = 1,
    calls = 0,
    tokens = 0,
    start = 0
  const memory = new Set<string>()
  const left = (time: number) => ({
    calls: caps.calls - calls,
    tokens: caps.tokens - tokens,
    seconds: caps.seconds - (time - first.time) / 1000,
  })
  const report = await drive(
    tasks,
    scope,
    panel,
    (_t, paired) => {
      if (prefix && i === events.length) return false
      start = events[i].time
      return canStart(paired, left(start))
    },
    async (_t, slots, r) => {
      const a = events[i++],
        b = events[i++]
      assert(
        a.kind === 'reserve' &&
          b.kind === 'settle' &&
          b.ticket === a.digest &&
          !b.halt &&
          b.run === r.run,
      )
      assert.deepEqual(a.request, r)
      assert(
        a.time >= events[i - 3].time && b.time >= a.time && b.time <= start + family.seconds * 1000,
      )
      const balance = left(a.time)
      assert(
        balance.calls >= r.width &&
          balance.tokens >= r.width * r.perCallTokens &&
          balance.seconds >= r.minSeconds,
      )
      assert(a.time + r.minSeconds * 1000 <= start + family.seconds * 1000)
      assert.equal(b.charges.length, slots.length)
      for (const c of b.charges as Charge[]) {
        const e = c.evidence
        assert(c.tokens && Number.isSafeInteger(e.generationMs) && Number.isSafeInteger(e.checkMs))
        assert(e.generationMs + e.checkMs <= b.time - a.time)
        if (e.memory) {
          assert(!memory.has(e.memory.name))
          memory.add(e.memory.name)
          assert.deepEqual(memoryReceipt(e.memory.name, e.memory.events, a.time, b.time), e.memory)
        }
        tokens += c.tokens
        calls++
      }
      return opening && i === opening.detail.entries ? opening.charges : (b.charges as Charge[])
    },
  )
  assert.equal(i, events.length - (prefix ? 0 : 1))
  if (!prefix) {
    assert(end.kind === 'decision')
    assert.deepEqual(report, end.detail)
  }
  assert(report.physical.calls === calls && report.physical.tokens === tokens)
  const budget = left(end.time)
  assert(
    budget.tokens >= 0 &&
      budget.seconds >= 0 &&
      budget.calls >= 0 &&
      end.time >= events[i - 1].time,
  )
  return { ...report, tip: end.digest, wallMs: end.time - first.time }
}

// A metered integrity stop on a single first call is terminal. Distinguish
// exposure and actual spending from the completed comparisons. This function
// never writes a decision, grants a replacement or runs an efficacy test.
export async function inspectThird(
  tasks: Task[],
  events: Events,
  scope: string,
  panel: string,
  amendment?: Amendment,
) {
  const { journal, opening } = await reviewedJournal(tasks, events, scope, panel, amendment)
  const a = journal.at(-2),
    b = journal.at(-1)
  assert(a?.kind === 'reserve' && b?.kind === 'settle' && b.ticket === a.digest && !b.halt)
  const report = await replayThird(tasks, journal.slice(0, -2), scope, panel, opening, true)
  assert(report.stop === 'reserve' && report.p === null && !report.signal)
  const i = report.rows.length
  assert(i >= rules.control && i < tasks.length && !needControl(report.rows))
  const task = tasks[i]
  assert.deepEqual(a.request, reserve(task, i, false, 0, scope, offers(task, false, 0)))
  assert(b.run === task.statementHash && b.charges.length === 1)
  const c = b.charges[0] as Charge,
    e = c.evidence,
    u = e.usage
  assert(
    e.fault === 'turn-integrity' &&
      u &&
      e.generationMs >= 0 &&
      Number.isSafeInteger(e.generationMs),
  )
  assert(
    c.tokens === u.tokens && c.tokens && c.tokens > 0 && c.tokens <= study.levels.medium.tokens,
  )
  assert(
    typeof u.output === 'number' && u.output > 0 && typeof u.cached === 'number' && u.cached >= 0,
  )
  assert(
    [c.tokens, u.cached, u.output].every(Number.isSafeInteger) && u.cached + u.output <= c.tokens,
  )
  const reason = e.integrity ? integrityIssue.parse(e.integrity) : null
  assert.deepEqual(e, {
    proof: null,
    checks: [],
    checkMs: 0,
    generationMs: e.generationMs,
    usage: { tokens: c.tokens, output: u.output, cached: u.cached },
    fault: 'turn-integrity',
    ...(reason ? { integrity: reason } : {}),
  })
  const wallMs = b.time - journal[0].time
  const p = report.physical
  assert(
    a.time >= journal[journal.length - 3].time &&
      b.time - a.time >= e.generationMs &&
      b.time - a.time <= family.seconds * 1000,
  )
  assert(
    canStart(false, {
      calls: caps.calls - p.calls,
      tokens: caps.tokens - p.tokens,
      seconds: caps.seconds - (a.time - journal[0].time) / 1000,
    }),
  )
  assert(wallMs <= caps.seconds * 1000)
  const charged = {
    calls: p.calls + 1,
    tokens: p.tokens + c.tokens,
    cached: p.cached + u.cached,
    output: p.output + u.output,
    activeMs: p.activeMs + e.generationMs,
    checkerMs: p.checkerMs,
    reasoning: null,
    knownReasoning: p.reasoning,
  }
  return {
    ...report,
    stop: 'integrity' as const,
    tip: b.digest,
    completedTip: report.tip,
    wallMs,
    charged,
    interruption: {
      offered: i + 1,
      target: b.run,
      fault: e.fault,
      reason,
      usage: u,
      generationMs: e.generationMs,
    },
  }
}
