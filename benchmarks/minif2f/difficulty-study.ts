import assert from 'node:assert/strict'
import { BudgetLedger, type Reservation } from '../../server/forecast/ledger.ts'
import { memoryReceipt } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import type { Task } from './panel.ts'
import { prompt } from './comparison.ts'
import { integrityIssue, type Effort, type Format } from './threads.ts'
import { examBand } from './escalation-panel.ts'
import { submissionText, checkSubmission, schemaHash } from './submissions.ts'
import {
  study,
  cost,
  add,
  dispatch,
  observations,
  type Environment,
  type Writer,
  type Slot,
  type Receipt,
  type Charge,
} from './budget-study.ts'
import { verdict } from './third-evidence.ts'
import {
  design,
  predict,
  decide,
  report,
  type Attempt,
  type Family,
  type Stop,
} from './difficulty-evidence.ts'

const guide = [
  'In addition to proof and note, assess your mathematical approach in the route field.',
  'Use complete if you can account for every mathematical step, even if Lean syntax or library names are uncertain.',
  'Use partial if you have a plausible approach but a substantive mathematical step is missing.',
  'Use none if you have no credible route beyond generic tactics.',
  'Always submit your best concrete attempt. Keep this rating out of the proof and technique note.',
].join('\n')
export const ratedPrompt = (t: Task, first?: Receipt) =>
  guide + '\n' + submissionText(t, first, true)
export const protocol = {
  campaign: 'difficulty-screen-1',
  model: study.model,
  levels: study.levels,
  checkerMs: study.checkerMs,
  caps: { calls: 428, tokens: 5600000, seconds: 43200 },
  family: { calls: 5, tokens: 220000, seconds: 4200 },
  withoutControl: { calls: 4, tokens: 190000, seconds: 4200 },
  minSeconds: { probe: 4200, repair: 3350, control: 2500, review: 1550 },
  design,
  guide: sha(guide),
  handoff: 'first proof, note and diagnostic only',
  schemas: {
    rated: schemaHash('rated'),
    attempt: schemaHash('attempt'),
    original: schemaHash('original'),
  },
} as const
const { campaign, caps } = protocol
type Step = keyof typeof protocol.minSeconds
type Events = ReturnType<BudgetLedger['events']>
type Offer = Slot & { format: Format }
type Hooks = {
  observe?: ReturnType<typeof observations>
  admit: (t: Task, index: number) => boolean
  mark: (detail: Record<string, unknown>) => void
  execute: (t: Task, slots: Offer[], r: Reservation) => Promise<Charge[]>
  progress?: Environment['progress']
}
function slots(t: Task, step: Step, first?: Receipt): Offer[] {
  if (step === 'probe')
    return [{ role: 'probe', format: 'rated', effort: 'medium', text: ratedPrompt(t) }]
  if (step === 'control')
    return [
      {
        role: 'relay',
        format: 'original',
        effort: 'medium',
        text: prompt({ task: t, role: 'probe' }),
      },
    ]
  assert(first)
  if (step === 'repair')
    return [{ role: 'stay', format: 'rated', effort: 'medium', text: ratedPrompt(t, first) }]
  const text = submissionText(t, first, true)
  const pair: Offer[] = [
    { role: 'relay', format: 'attempt', effort: 'medium', text },
    { role: 'relay', format: 'attempt', effort: 'xhigh', text },
  ]
  if (parseInt(sha(campaign + '|' + t.statementHash)[0], 16) % 2) pair.reverse()
  return pair
}
export const budget = (i: number) =>
  i < design.initial ? protocol.family : protocol.withoutControl
export function canStart(i: number, left: { calls: number; seconds: number; tokens: number }) {
  const b = budget(i)
  return left.calls >= b.calls && left.tokens >= b.tokens && left.seconds >= b.seconds
}
function initial(tasks: Task[], scope: string, panel: string) {
  assert.equal(tasks.length, design.offers)
  assert.equal(new Set(tasks.map((t) => t.statementHash)).size, tasks.length)
  assert.equal(new Set(tasks.map((t) => t.family)).size, tasks.length)
  const targets = tasks.map((t, i) => {
    assert(t.split === 'Valid' && t.opens && !t.induction)
    if (i < design.initial && i % 5 === 0)
      assert.equal(tasks.slice(i, i + 5).filter((x) => examBand(x) === 'early').length, 2)
    return {
      target: t.statementHash,
      family: sha(t.family),
      band: examBand(t),
      probe: sha(ratedPrompt(t)),
    }
  })
  return { scope, panel, protocol, targets }
}

export async function screenFamily(
  t: Task,
  index: number,
  scope: string,
  io: Pick<Hooks, 'mark' | 'execute'>,
  observe: ReturnType<typeof observations>,
  physical: ReturnType<typeof cost>,
  journal: string = campaign,
  lostConversation = false,
) {
  const target = t.statementHash
  let at = 0
  const wave = async (step: Step, first?: Receipt) => {
    const group = slots(t, step, first)
    const bills = await io.execute(t, group, {
      campaign: journal,
      caps,
      scope,
      run: target,
      runCaps: budget(index),
      at,
      width: group.length,
      perCallTokens: Math.max(...group.map((s) => protocol.levels[s.effort].tokens)),
      minSeconds: protocol.minSeconds[step],
      context: {
        index,
        step,
        slots: group.map(({ text, ...s }) => ({
          ...s,
          prompt: sha(text),
          schema: protocol.schemas[s.format],
        })),
      },
    })
    assert.equal(bills.length, group.length)
    at += bills.length
    return group.map((slot, j) => {
      const { e, item } = observe(slot, t, bills[j], first)
      const result: Attempt = {
        status: item.status,
        issue: checkSubmission(e),
        route: e.route ?? null,
        lines: e.proof ? e.proof.split('\n').length : null,
        cost: cost(),
      }
      assert.equal(result.status === 'invalid', !!result.issue)
      add(result.cost, e)
      add(physical, e)
      return { result, e, effort: slot.effort }
    })
  }
  const [first] = await wave('probe')
  const row: Family = {
    target,
    family: sha(t.family),
    band: examBand(t),
    first: first.result,
    second: null,
    pair: null,
  }
  if (lostConversation) {
    assert(row.first.status === 'rejected')
    row.interruption = 'repair_unavailable'
    return row
  }
  if (row.first.status === 'rejected') {
    const [second] = await wave('repair', first.e)
    row.second = second.result
    if (row.second.status === 'rejected') {
      const decision = predict(row.first, row.second)
      // These are durable pre-outcome decisions. The assay never supplies
      // text to a reviewer, earns a win or changes the live schedule.
      io.mark({ scope, index, target, decision })
      let control: Attempt | null = null
      if (index < design.initial) {
        control = (await wave('control'))[0].result
        io.mark({ scope, index, target, blank: control.issue === 'empty' })
      }
      const pair = await wave('review', first.e)
      row.pair = {
        decision,
        control,
        medium: pair.find((v) => v.effort === 'medium')!.result,
        xhigh: pair.find((v) => v.effort === 'xhigh')!.result,
      }
    }
  }
  return row
}

async function drive(tasks: Task[], scope: string, panel: string, io: Hooks, rows: Family[] = []) {
  const observe = io.observe ?? observations(panel)
  const physical = cost()
  let stop: Stop = 'reserve'
  for (const [index, t] of tasks.entries()) {
    if (!io.admit(t, index)) break
    const row = await screenFamily(t, index, scope, io, observe, physical)
    rows.push(row)
    const d = decide(rows)
    io.progress?.({
      n: rows.length,
      firstVerdicts: rows.filter((r) => verdict(r.first)).length,
      pairs: rows.filter((r) => r.pair).length,
      physical: { ...physical },
      stop: d,
    })
    if (d) {
      stop = d
      break
    }
  }
  const answer = report(rows, stop)
  assert.deepEqual(answer.physical, physical)
  return answer
}
export async function runScreen(
  tasks: Task[],
  db: BudgetLedger,
  scope: string,
  panel: string,
  io: Environment,
) {
  const detail = initial(tasks, scope, panel)
  assert.equal(db.events(campaign).length, 0, 'Single use')
  io.before()
  db.record(campaign, 'start', detail)
  const writers = new Map<Effort, Writer>()
  function close() {
    for (const w of writers.values()) w.close()
    writers.clear()
  }
  try {
    const result = await drive(tasks, scope, panel, {
      admit(t, i) {
        close()
        return canStart(i, db.available(campaign, t.statementHash, caps, caps))
      },
      mark: (detail) => db.record(campaign, 'screen', detail),
      execute: (t, group, r) => dispatch(db, io, writers, t, group, r, panel),
      progress: io.progress,
    })
    return db.record(campaign, 'end', result)
  } finally {
    close()
  }
}

export async function auditScreen(
  tasks: Task[],
  events: Events,
  scope: string,
  panel: string,
  inspect = false,
  checkpoint?: { observe: ReturnType<typeof observations> },
) {
  const first = events[0],
    end = events.at(-1)
  assert(first?.kind === 'decision' && first.run === 'start' && end)
  assert.deepEqual(first.detail, initial(tasks, scope, panel))
  if (inspect || checkpoint) assert(end.kind === 'settle' && !end.halt && !(inspect && checkpoint))
  else assert(end.kind === 'decision' && end.run === 'end', 'Incomplete experiment')
  assert(
    events.every((x, i) => Number.isSafeInteger(x.time) && (!i || x.time >= events[i - 1].time)),
  )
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
  // An inspection reconstructs the completed prefix at the last family
  // boundary, and separately accounts for the metered, interrupted family.
  const terminal = inspect && end.kind === 'settle' ? end.run : null
  const completed: Family[] = []
  const interrupted = Symbol('metered_termination')
  const partial = cost()
  const result = await drive(
    tasks,
    scope,
    panel,
    {
      observe: checkpoint?.observe,
      admit(_t, index) {
        if (checkpoint && index === design.viability) return false
        assert(events[i])
        start = events[i].time
        return canStart(index, left(start))
      },
      mark(detail) {
        const e = events[i++]
        assert(e?.kind === 'decision' && e.run === 'screen')
        assert.deepEqual(e.detail, detail)
      },
      async execute(t, group, r) {
        const a = events[i++],
          b = events[i++]
        assert(
          a?.kind === 'reserve' &&
            b?.kind === 'settle' &&
            b.ticket === a.digest &&
            !b.halt &&
            b.run === r.run,
        )
        assert.deepEqual(a.request, r)
        const balance = left(a.time)
        assert(
          balance.calls >= r.width &&
            balance.tokens >= r.width * r.perCallTokens &&
            balance.seconds >= r.minSeconds,
        )
        const deadline = start + r.runCaps.seconds * 1000
        assert(a.time + r.minSeconds * 1000 <= deadline && b.time <= deadline)
        assert.equal(b.charges.length, group.length)
        const bills = b.charges as Charge[]
        for (const [j, c] of bills.entries()) {
          const e = c.evidence
          assert(
            c.tokens &&
              Number.isSafeInteger(c.tokens) &&
              c.tokens > 0 &&
              c.tokens <= protocol.levels[group[j].effort].tokens,
          )
          assert(Number.isSafeInteger(e.generationMs) && Number.isSafeInteger(e.checkMs))
          assert(
            e.generationMs >= 0 && e.checkMs >= 0 && e.generationMs + e.checkMs <= b.time - a.time,
          )
          if (e.memory) {
            assert(!memory.has(e.memory.name))
            memory.add(e.memory.name)
            assert.deepEqual(
              memoryReceipt(e.memory.name, e.memory.events, a.time, b.time),
              e.memory,
            )
          }
          tokens += c.tokens
          calls++
          if (terminal === t.statementHash) {
            const u = e.usage
            assert(
              u &&
                u.tokens === c.tokens &&
                typeof u.output === 'number' &&
                typeof u.cached === 'number',
            )
            assert(
              [u.cached, u.output].every(Number.isSafeInteger) &&
                u.output > 0 &&
                u.cached >= 0 &&
                u.cached + u.output <= c.tokens,
            )
            partial.calls++
            partial.tokens += c.tokens
            partial.cached += u.cached
            partial.output += u.output
            partial.checkerMs += e.checkMs
            partial.activeMs += e.generationMs + e.checkMs
            if (e.fault) {
              assert(
                b === end &&
                  e.fault === 'turn-integrity' &&
                  !e.proof &&
                  !e.turn &&
                  !e.checks.length &&
                  !e.checkMs,
              )
              integrityIssue.parse(e.integrity)
            }
          }
        }
        if (inspect && b === end) {
          assert(bills.some((c) => c.evidence.fault === 'turn-integrity'))
          throw interrupted
        }
        return bills
      },
    },
    completed,
  ).catch((err) => {
    if (err !== interrupted) throw err
    return null
  })
  assert(Object.values(left(end.time)).every((n) => n >= 0))
  const times = { wallMs: end.time - first.time, tip: end.digest }
  if (!result) {
    assert(inspect && i === events.length && tasks[completed.length].statementHash === terminal)
    const prefix = report(completed, 'integrity')
    assert.equal(prefix.physical.calls + partial.calls, calls)
    assert.equal(prefix.physical.tokens + partial.tokens, tokens)
    return {
      ...prefix,
      ...times,
      interruption: { target: terminal, ...partial, reasoning: null },
      charged: { calls, tokens },
    }
  }
  if (checkpoint) {
    assert(
      i === events.length &&
        result.offers === design.viability &&
        result.stop === 'reserve' &&
        decide(result.rows) === null,
    )
    assert(result.physical.calls === calls && result.physical.tokens === tokens)
    return { ...result, ...times }
  }
  assert.equal(i, events.length - 1)
  assert(end.kind === 'decision' && !inspect)
  assert.deepEqual(end.detail, result)
  assert(result.physical.calls === calls && result.physical.tokens === tokens)
  return { ...result, ...times }
}
