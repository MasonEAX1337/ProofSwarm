import assert from 'node:assert/strict'
import { BudgetLedger, type Reservation } from '../../server/forecast/ledger.ts'
import { memoryReceipt } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { hash, type Task } from './panel.ts'
import {
  cost,
  add,
  observations,
  type Charge,
  type Environment,
  type Slot,
  type Receipt,
} from './budget-study.ts'
import { ratedPrompt } from './difficulty-study.ts'
import { examBand } from './escalation-panel.ts'
import { checkSubmission, schemaHash } from './submissions.ts'
import { three, retainedBlock, type Execute } from './priority-workers.ts'
import {
  priority,
  choices,
  stopping,
  comparison,
  type Block,
  type Offer,
} from './priority-evidence.ts'

const { width, level, blockSeconds } = priority
const family = { calls: 2, tokens: 2 * level.tokens, seconds: blockSeconds }
const reserve = { calls: 2 * width, tokens: 2 * width * level.tokens, seconds: blockSeconds }
type Window = NonNullable<Receipt['verifierSlot']>
function timeline(
  campaign: string,
  db: BudgetLedger,
  expected: Map<string, string>,
  windows: Window[],
) {
  let peak = 0,
    last = 0
  let pending: number[] = [],
    stage = -1
  const busy = new Set<string>()
  for (const r of db.db.prepare('SELECT campaign,body,hash FROM events ORDER BY seq').all()) {
    const key = String(r.campaign),
      e = JSON.parse(String(r.body))
    assert.equal(expected.get(String(r.hash)), key)
    expected.delete(String(r.hash))
    assert(e.version === 1 && Number.isSafeInteger(e.time) && e.time >= last)
    last = e.time
    if (key === campaign) {
      if (e.run === 'end' && e.detail.stop === 'reserve') assert(pending.splice(0).length === width)
      assert(e.kind === 'decision' && !busy.size && !pending.length)
      if (e.run === 'choices') {
        stage = 1
        pending = [...e.detail.picks.dispatch]
      }
      if (e.run === 'boundary') {
        stage = 0
        pending = Array.from({ length: width }, (_, i) => width * e.detail.block + i)
      }
    } else if (e.kind === 'reserve') {
      assert(
        !busy.has(key) && e.request.at === stage && e.request.context.index === pending.shift(),
      )
      busy.add(key)
      peak = Math.max(peak, busy.size)
    } else assert(e.kind === 'settle' && busy.delete(key))
  }
  assert(!busy.size && !expected.size && peak <= priority.concurrency)
  let queueMs = 0
  last = 0
  for (const w of windows.sort((a, b) => a.start - b.start || a.end - b.end)) {
    assert(last <= w.start)
    last = w.end
    queueMs += w.start - w.queued
  }
  return { peak, queueMs }
}
export function targets(tasks: Task[]) {
  return assignmentFor(tasks, priority.blocks, examBand)
}
export function assignmentFor<B extends string>(
  tasks: Task[],
  size: number,
  classify: (task: Task) => B,
) {
  const n = size * width
  assert(
    tasks.length === n &&
      new Set(tasks.map((t) => t.family)).size === n &&
      new Set(tasks.map((t) => t.statementHash)).size === n,
  )
  return tasks.map((t, index) => {
    assert(t.split === 'Valid' && t.opens && !t.induction)
    return {
      index,
      target: t.statementHash,
      family: sha(t.family),
      band: classify(t),
      prompt: sha(ratedPrompt(t)),
    } as const
  })
}

// Live and read-only evaluation use the same state machine. Each barrier
// commits the tips of every independent journal before admitting more work.
export async function priorityStudy(
  tasks: Task[],
  db: BudgetLedger,
  scope: string,
  panel: string,
  io?: Environment,
) {
  return queueStudy(
    tasks,
    db,
    scope,
    panel,
    {
      protocol: priority,
      classify: examBand,
      choices,
      stopping,
      comparison,
      reserve,
      groupSize: 1,
    },
    io,
  )
}

type Queue<B extends string, P> = {
  rows: (Omit<Offer, 'band'> & { band: B; second: Block['rows'][number]['second'] })[]
  picks: P
}
type Rules<B extends string, P extends { dispatch: number[] }, R> = {
  protocol: {
    campaign: string
    blocks: number
    level: typeof level
    blockSeconds: typeof blockSeconds
    width: typeof width
    caps: { tokens: number; calls: number; seconds: number }
  }
  classify: (t: Task) => B
  choices: (offers: (Omit<Offer, 'band'> & { band: B })[], previous: P[]) => P
  stopping: (b: Queue<B, P>[]) => string | null
  comparison: (b: Queue<B, P>[]) => R
  reserve: { calls: number; tokens: number; seconds: number }
  groupSize: number
}
export async function queueStudy<B extends string, P extends { dispatch: number[] }, R>(
  tasks: Task[],
  db: BudgetLedger,
  scope: string,
  panel: string,
  rules: Rules<B, P, R>,
  io?: Environment,
) {
  const { protocol, classify, choices, stopping, comparison, reserve, groupSize } = rules
  const { campaign, caps } = protocol
  const journal = (index: number) => campaign + '-' + index
  const assignment = assignmentFor(tasks, protocol.blocks, classify)
  const observe = observations(panel, true),
    physical = cost()
  const blocks: Queue<B, P>[] = [],
    windows: Window[] = []
  const expected = new Map<string, string>(),
    memory = new Set<string>()
  let cursor = 0
  if (io) {
    assert(!db.db.prepare('SELECT 1 FROM events LIMIT 1').get(), 'Already started')
    io.before()
  }
  function mark(run: string, detail: Record<string, unknown>) {
    if (io) db.record(campaign, run, detail)
    const e = db.events(campaign)[cursor++]
    assert(e?.kind === 'decision' && e.run === run)
    assert.deepEqual(e.detail, detail)
    expected.set(e.digest, campaign)
    return e
  }
  const start = mark('start', { scope, panel, priority: protocol, assignment, reserve })
  const tips = new Map<number, string>()
  let stop: string | null = null
  while (!stop) {
    const block = blocks.length
    const opening = mark('boundary', { block, spent: { ...physical } })
    const elapsed = opening.time - start.time
    if (
      block % groupSize === 0 &&
      (elapsed + 1000 * reserve.seconds > 1000 * caps.seconds ||
        physical.tokens + reserve.tokens > caps.tokens ||
        physical.calls + reserve.calls > caps.calls)
    ) {
      stop = 'reserve'
      break
    }
    const group = assignment.slice(block * width, (block + 1) * width)
    const deadline = Math.min(opening.time + 1000 * blockSeconds, start.time + 1000 * caps.seconds)
    let barrier = opening.time
    let latest = barrier
    async function play(execute?: Execute) {
      async function turn(index: number, prior?: Receipt) {
        const task = tasks[index]
        const slot: Slot = {
          role: prior ? 'stay' : 'probe',
          format: 'rated',
          effort: 'medium',
          text: ratedPrompt(task, prior),
        }
        const request: Reservation = {
          run: task.statementHash,
          campaign: journal(index),
          scope,
          at: prior ? 1 : 0,
          caps: family,
          runCaps: family,
          width: 1,
          minSeconds: 1200,
          perCallTokens: level.tokens,
          context: {
            index,
            block,
            role: slot.role,
            effort: slot.effort,
            format: slot.format,
            prompt: sha(slot.text),
            schema: schemaHash('rated'),
          },
        }
        if (execute) {
          assert(db.now() + request.minSeconds * 1000 <= deadline)
          await execute(task, slot, request)
        }
        const entries = db.events(request.campaign)
        const a = entries[request.at * 2],
          b = entries[request.at * 2 + 1]
        assert(
          a?.kind === 'reserve' &&
            b?.kind === 'settle' &&
            !b.halt &&
            b.ticket === a.digest &&
            b.run === request.run &&
            b.charges.length === 1,
        )
        assert.deepEqual(a.request, request)
        assert(
          a.time >= barrier &&
            a.time + request.minSeconds * 1000 <= deadline &&
            a.time <= b.time &&
            b.time <= deadline,
        )
        expected.set(a.digest, request.campaign)
        expected.set(b.digest, request.campaign)
        latest = Math.max(latest, b.time)
        tips.set(index, b.digest)
        const { item, e } = observe(slot, task, b.charges[0] as Charge, prior)
        assert(
          Number.isSafeInteger(e.generationMs) &&
            Number.isSafeInteger(e.checkMs) &&
            e.generationMs + e.checkMs <= b.time - a.time,
        )
        if (e.proof) {
          const win = e.verifierSlot
          assert(win && Object.values(win).every(Number.isSafeInteger))
          assert(
            a.time + e.generationMs <= win.queued &&
              win.queued <= win.start &&
              win.end <= b.time &&
              win.end - win.start === e.checkMs,
          )
          windows.push(win)
        } else assert(!e.verifierSlot && e.checkMs === 0)
        if (e.memory) {
          assert(!memory.has(e.memory.name))
          memory.add(e.memory.name)
          assert.deepEqual(memoryReceipt(e.memory.name, e.memory.events, a.time, b.time), e.memory)
        }
        const result = {
          status: item.status,
          issue: checkSubmission(e),
          route: e.route ?? null,
          lines: e.proof ? e.proof.split('\n').length : null,
          cost: cost(),
        }
        assert.equal(result.status === 'invalid', !!result.issue)
        add(result.cost, e)
        add(physical, e)
        return { result, e }
      }
      const first = await three(group, ({ index }) => turn(index))
      const offers = group.map(({ index, target, family, band }, i) => ({
        index,
        target,
        family,
        band,
        first: first[i].result,
      }))
      const picks = choices(
        offers,
        blocks.map((b) => b.picks),
      )
      const decision = mark('choices', { block, picks, tips: group.map((g) => tips.get(g.index)) })
      assert(decision.time >= latest)
      barrier = decision.time
      const second = await three(picks.dispatch, (i) => turn(i, first[i - block * width].e))
      const rows = offers.map((r) => ({
        ...r,
        second: second[picks.dispatch.indexOf(r.index)]?.result ?? null,
      }))
      return { rows, picks }
    }
    const result = io ? await retainedBlock(db, io, panel, play) : await play()
    blocks.push(result)
    const settled = mark('settled', {
      block,
      tips: group.map((g) => tips.get(g.index)),
      spent: { ...physical },
      result: hash(result),
    })
    assert(
      settled.time >= latest &&
        settled.time <= deadline &&
        physical.tokens <= caps.tokens &&
        physical.calls <= caps.calls,
    )
    stop = stopping(blocks)
    io?.progress?.({
      blocks: blocks.length,
      offers: blocks.length * width,
      physical,
      wallMs: settled.time - start.time,
      stop,
    })
  }
  const end = mark('end', { stop, physical, blocks: blocks.length })
  const wallMs = end.time - start.time
  assert(wallMs <= 1000 * caps.seconds)
  const timing = timeline(campaign, db, expected, windows)
  return {
    tip: end.digest,
    scope,
    panel,
    stop,
    physical,
    wallMs,
    ...timing,
    blocks,
    comparison: comparison(blocks),
  }
}
