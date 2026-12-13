// Separate unit boundaries keep an expired submission out of later families.
// All reservations still use the original campaign, absolute clock and ledger.
import assert from 'node:assert/strict'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { config, play, summary, type Pair } from './comparison.ts'
import { type Task } from './panel.ts'
import {
  run,
  replay,
  Unresolved,
  validateAmendment,
  type Amendment,
  type Events,
  type IO,
} from './matched.ts'

const { campaign, caps } = config
const compact = (rows: Pair[]) =>
  rows.map((r) => ({
    target: r.target,
    probe: r.calls.find((c) => c.role === 'probe')!.ok,
    retry: r.retry,
    handoff: r.handoff,
    staged: r.staged,
  }))
export function totals(events: Events) {
  const held = events.filter((x) => x.kind === 'reserve')
  const settled = events.filter((x) => x.kind === 'settle')
  assert.equal(held.length, settled.length)
  let tokens = 0,
    ms = 0
  for (const [i, s] of settled.entries()) {
    assert.equal(s.ticket, held[i].digest)
    const amount = s.charges[0].tokens
    assert(
      !s.halt && s.charges.length === 1 && amount && amount > 0 && amount <= config.slot.tokens,
    )
    tokens += amount
    ms += s.time - held[i].time
  }
  const wallMs = events.at(-1)!.time - events[0].time
  assert(held.length <= caps.calls && tokens <= caps.tokens && wallMs <= caps.seconds * 1000)
  return { calls: held.length, tokens, ms, wallMs }
}
function order(prior: Events) {
  const jobs = prior.filter((e) => e.kind === 'reserve')
  return {
    branches: new Set(
      jobs
        .filter((e) => ['retry', 'handoff'].includes(String(e.request.context.role)))
        .map((e) => e.request.context.target),
    ).size,
    stages: jobs.filter((e) => e.request.context.role === 'base').length,
    previous: prior.at(-1)!.digest,
  }
}
export async function opening(
  tasks: Task[],
  events: Events,
  original: string,
  amendment: Amendment,
) {
  const change = events.find((x) => x.kind === 'decision' && x.run === 'amendment')
  assert(change?.kind === 'decision')
  assert.deepEqual(change.detail, amendment)
  await validateAmendment(tasks, events.slice(0, events.indexOf(change)), original, amendment)
  const prior = events.filter((e) => e !== change)
  const last = prior.at(-1)
  assert(last?.kind === 'settle' && last.charges[0].evidence?.fault === 'checker')
  const reader = replay(prior, original, amendment, last.digest)
  let complete: Pair[] = []
  await assert.rejects(
    play(tasks, reader.ask, (task, rows) => {
      reader.reserve(task)
      complete = rows
    }),
    Unresolved,
  )
  assert.equal(reader.position(), prior.length)
  assert.equal(complete.length, 9)
  assert.equal(totals(events).calls, 19)
  return complete
}
export async function reviewUnit(t: Task, prior: Events, slice: Events, digest: string) {
  const start = slice[0],
    end = slice.at(-1)
  const unit = order(prior)
  assert(start.kind === 'decision' && start.run === 'start' && end)
  assert.deepEqual(start.detail, { config, targets: [t.statementHash], digest, unit })
  const censored =
    end.kind === 'settle' && !end.halt && end.charges[0].evidence?.fault === 'checker_deadline'
  const reader = replay(slice, digest, undefined, censored ? end.digest : undefined)
  const played = play([t], reader.ask, reader.reserve, unit)
  if (censored) {
    await assert.rejects(played, Unresolved)
    assert.equal(reader.position(), slice.length)
    return null
  }
  const rows = await played
  assert(end.kind === 'decision' && end.run === 'end')
  assert.deepEqual(end.detail.stats, summary(rows))
  assert.equal(reader.position(), slice.length - 1)
  return rows[0]
}
export async function independent(
  tasks: Task[],
  ledger: BudgetLedger,
  digest: string,
  from: string,
  io: IO,
) {
  assert.equal(ledger.events(campaign).at(-1)?.digest, from, 'Changed ledger')
  assert.equal(new Set(tasks.map((t) => t.family)).size, tasks.length)
  assert(tasks.every((t) => t.split === 'Valid'))
  let count = 0
  for (const t of tasks) {
    const prior = ledger.events(campaign)
    const unit = order(prior)
    try {
      await run([t], ledger, digest, io, undefined, unit)
    } catch (e) {
      if (!(e instanceof Error && e.message === 'Campaign halted: checker_deadline')) throw e
    }
    const events = ledger.events(campaign)
    const paired = await reviewUnit(t, prior, events.slice(prior.length), digest)
    const { calls, tokens } = totals(events)
    console.error(JSON.stringify({ completed: ++count, calls, tokens, unresolved: !paired }))
  }
}
export async function review(
  tasks: Task[],
  events: Events,
  original: string,
  amendment: Amendment,
  digest: string,
  from: string,
) {
  const split = events.findIndex((e) => e.digest === from) + 1
  assert(split > 0)
  const early = await opening(tasks, events.slice(0, split), original, amendment)
  const later: Pair[] = []
  const censored = [tasks[early.length].statementHash]
  let i = split
  for (const task of tasks.slice(early.length + 1)) {
    let j = i + 1
    while (j < events.length) {
      const e = events[j]
      if (e.kind === 'decision' && e.run === 'start') break
      j++
    }
    const pair = await reviewUnit(task, events.slice(0, i), events.slice(i, j), digest)
    if (pair) later.push(pair)
    else censored.push(task.statementHash)
    i = j
  }
  assert.equal(i, events.length)
  const all = [...early, ...later]
  assert.equal(all.length + censored.length, tasks.length)
  const s = summary(all)
  return {
    exploratory: true,
    advance: false,
    offered: tasks.length,
    unresolved: censored,
    beforeInterruption: summary(early.slice(0, 3)),
    afterAmendment: summary(early.slice(3)),
    independentBlock: summary(later),
    completePairs: { ...s, advance: false },
    pairs: compact(all),
    physical: totals(events),
    tip: events.at(-1)!.digest,
  }
}
