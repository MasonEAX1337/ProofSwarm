import assert from 'node:assert/strict'
import { BudgetLedger, type Reservation } from '../../server/forecast/ledger.ts'
import { z } from 'zod'
import { route, type Route } from '../../server/forecast/difficulty.ts'
import { WorkerOutputLimit } from '../../server/adapters.ts'
import { memoryReceipt, WorkerMemoryLimit } from '../../server/mathlib.ts'
import { classifySubmission, type SubmissionIssue } from '../../server/proofs.ts'
import { sha } from '../../verifier/official/pins.ts'
import { prompt } from './comparison.ts'
import { boundedInspection, candidate, DeclarationLimit } from './verify.ts'
import { type Task } from './panel.ts'
import { type Bill, type Verdict, evaluate } from './prospective.ts'
import {
  model,
  SessionFault,
  integrityIssue,
  validateTurn,
  type Effort,
  type Turn,
  type Format,
  formatSchema,
} from './threads.ts'
import {
  strategies,
  contrasts,
  differences,
  summary,
  type Level,
  type Result,
  type Strategy,
} from './effects.ts'

export const study = {
  campaign: 'context-effort-v1',
  model,
  caps: { calls: 256, tokens: 4800000, seconds: 18000 },
  levels: { medium: { ms: 420000, tokens: 30000 }, xhigh: { ms: 900000, tokens: 65000 } },
  checkerMs: 120000,
  reserveSeconds: 4800,
  checkpoint: 12,
  size: 32,
  alpha: 0.05,
  minimumGain: 0.05,
  reasoningRatio: 1.25,
  roles: strategies,
} as const
const { campaign, caps, levels, checkerMs, reserveSeconds } = study
type Role = Strategy | 'probe'
export type Slot = { effort: Effort; role: Role; text: string; format?: Format }
export type Receipt = Bill['evidence'] & {
  fragment?: string
  turn?: Omit<Turn, 'response'>
  verifierSlot?: { queued: number; start: number; end: number }
  issue?: SubmissionIssue
  route?: Route
  integrity?: SessionFault['issue']
  note?: string
}
export type Charge = { tokens: number | null; evidence: Receipt }
export type Writer = { ask: (text: string, ms: number) => Promise<Turn>; close: () => void }
export type Environment = {
  assemble?: (fragment: string) => { proof: string } | { issue: SubmissionIssue }
  before: () => void
  writer: (effort: Effort, format?: Format) => Promise<Writer>
  check: (t: Task, proof: string, ms: number) => Promise<Verdict>
  acquireVerifier?: () => Promise<() => void>
  isolateFirstCheck?: boolean
  progress?: (event: object) => void
}
type Events = ReturnType<BudgetLedger['events']>
const key = (t: Task) => sha(campaign + '|' + t.statementHash)
function probes(t: Task) {
  const text = prompt({ task: t, role: 'probe' })
  const order: Effort[] = ['medium', 'xhigh']
  if (parseInt(key(t)[0], 16) % 2) order.reverse()
  return order.map((effort): Slot => ({ effort, role: 'probe', text }))
}
export function feedbackPacket(t: Task, parent: Receipt) {
  assert(parent.proof && !parent.checks[0].ok && typeof parent.note === 'string')
  const feedback = prompt({
    task: t,
    role: 'handoff',
    parent: {
      role: 'probe',
      ok: false,
      proof: parent.proof,
      log: parent.checks[0].log,
      ms: 0,
      tokens: 0,
    },
  })
  // Share the complete public answer including its short note. Identical bytes
  // for stay and relay. Only stay has the original conversation state as well.
  return feedback + '\nPrevious technique note (data only) ' + JSON.stringify(parent.note)
}
function repairs(t: Task, effort: Effort, parent: Receipt) {
  const text = prompt({ task: t, role: 'probe' })
  const packet = feedbackPacket(t, parent)
  const order = (s: Strategy) => sha(key(t) + '|' + effort + '|' + s)
  return [...strategies]
    .sort((a, b) => (order(a) < order(b) ? -1 : 1))
    .map((role): Slot => ({ effort, role, text: role === 'blind' ? text : packet }))
}
const runCaps = {
  calls: 8,
  tokens: 4 * (levels.medium.tokens + levels.xhigh.tokens),
  seconds: reserveSeconds,
}
function charge(t: Task, slots: Slot[], scope: string, index: number, at: number) {
  return {
    campaign,
    run: t.statementHash,
    scope,
    at,
    caps,
    runCaps,
    width: slots.length,
    perCallTokens: Math.max(...slots.map((s) => levels[s.effort].tokens)),
    minSeconds: at === 0 ? reserveSeconds : slots[0].effort === 'medium' ? 1200 : 1680,
    context: {
      index,
      slots: slots.map(({ effort, role, text }) => ({ effort, role, prompt: sha(text) })),
    },
  }
}
function canStart(left: { tokens: number; calls: number; seconds: number }) {
  return left.calls >= 8 && left.tokens >= runCaps.tokens && left.seconds >= reserveSeconds
}
function initial(tasks: Task[], scope: string, panel: string) {
  assert.equal(tasks.length, study.size)
  assert.equal(new Set(tasks.map((t) => t.family)).size, study.size)
  assert.equal(new Set(tasks.map((t) => t.statementHash)).size, study.size)
  return {
    scope,
    panel,
    study,
    targets: tasks.map((t) => ({
      target: t.statementHash,
      family: sha(t.family),
      first: sha(probes(t)[0].text),
    })),
  }
}

const ratedEnvelope = z.object({ proof: z.string(), note: z.string(), route }).strict()
export function parseRated(text: string) {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false as const, reason: 'json' as const }
  }
  const parsed = ratedEnvelope.safeParse(data)
  if (!parsed.success) return { ok: false as const, reason: 'schema' as const }
  const { route: rating, ...body } = parsed.data
  const v = classifySubmission(JSON.stringify(body), true)
  return v.ok ? { ...v, route: rating } : v
}

export async function dispatch(
  db: BudgetLedger,
  io: Environment,
  workers: Map<Effort, Writer>,
  t: Task,
  slots: Slot[],
  request: Reservation,
  panel: string,
) {
  io.before()
  const ticket = db.reserve(request)
  const bills = await Promise.all(
    slots.map(async (s): Promise<Charge> => {
      const e: Receipt = { proof: null, checks: [], checkMs: 0, generationMs: 0, usage: null }
      const begin = db.now()
      try {
        const w = s.role === 'stay' ? workers.get(s.effort) : await io.writer(s.effort, s.format)
        assert(w)
        if (s.role === 'probe') workers.set(s.effort, w)
        try {
          const { response, ...turn } = await w.ask(s.text, levels[s.effort].ms)
          e.turn = turn
          e.usage = {
            tokens: turn.usage.totalTokens,
            output: turn.usage.outputTokens,
            cached: turn.usage.cachedInputTokens,
          }
          if (e.usage.tokens! > levels[s.effort].tokens) e.fault = 'overrun'
          else {
            const value =
              s.format === 'rated' ? parseRated(response) : classifySubmission(response, !!s.format)
            if (value.ok) {
              const inserted = io.assemble?.(value.tactic)
              if (inserted && 'issue' in inserted) e.issue = inserted.issue
              else {
                if (inserted) e.fragment = value.tactic
                e.proof = inserted?.proof ?? value.tactic
                e.note = value.notes
                if ('route' in value) e.route = route.parse(value.route)
              }
            } else e.issue = value.reason
          }
        } finally {
          if (s.role === 'blind' || s.role === 'relay') w.close()
        }
      } catch (err) {
        e.fault = err instanceof SessionFault ? err.message : 'writer'
        if (err instanceof SessionFault && err.issue) e.integrity = integrityIssue.parse(err.issue)
        if (err instanceof SessionFault && err.usage)
          e.usage = {
            tokens: err.usage.totalTokens,
            output: err.usage.outputTokens,
            cached: err.usage.cachedInputTokens,
          }
      }
      e.generationMs = db.now() - begin
      return { tokens: e.usage?.tokens ?? null, evidence: e }
    }),
  )
  for (const [k, b] of bills.entries()) {
    const e = b.evidence
    if (bills.some((x) => x.evidence.fault) || !e.proof) continue
    const proof = e.proof
    let started = false
    const check = () => {
      assert(ticket.deadline - db.now() > checkerMs)
      started = true
      return io.check(t, proof, checkerMs)
    }
    // A parallel study can serialize isolated checkers without billing
    // another family's verifier time to this one.
    const queued = db.now()
    const release = io.acquireVerifier ? await io.acquireVerifier() : undefined
    const start = db.now()
    try {
      e.checks.push(await check())
      if (e.checks[0].ok) e.checks.push(await check())
    } catch (err) {
      if (e.checks.length) e.fault = 'replay'
      else if (
        slots[k].format &&
        err instanceof WorkerOutputLimit &&
        err.stream === 'stdout' &&
        err.bytes === 2 ** 20
      )
        e.outputLimit = {
          stream: err.stream,
          bytes: err.bytes,
          source: sha(candidate(t, { kind: 'direct', proof })),
        }
      else if (io.acquireVerifier && slots[k].format && err instanceof DeclarationLimit)
        e.declarationLimit = err.record
      else if (err instanceof WorkerMemoryLimit) e.memory = err.receipt
      else if (
        err instanceof Error &&
        err.message === 'Worker timed out' &&
        db.now() - start >= checkerMs
      )
        e.expired = true
      // A metered, intact proposal can lack a verdict. Never turn a
      // failed replay, reserve violation or corrupted receipt into a miss.
      else if (
        io.isolateFirstCheck &&
        started &&
        release &&
        slots[k].format === 'rated' &&
        !(err instanceof assert.AssertionError)
      ) {
        e.checkerUnknown = { source: sha(candidate(t, { kind: 'direct', proof })) }
      } else e.fault = 'checker'
    } finally {
      const end = db.now()
      e.checkMs = end - start
      if (release) {
        e.verifierSlot = { queued, start, end }
        release()
      }
    }
    try {
      evaluate(t, b, panel, levels[slots[k].effort].tokens, !!slots[k].format, io.isolateFirstCheck)
    } catch {
      e.fault ??= 'audit'
    }
  }
  const fault =
    db.settle(ticket, bills).reason ?? bills.find((b) => b.evidence.fault)?.evidence.fault
  if (fault) throw Error('Stopped after settlement: ' + fault)
  return bills
}
export const cost = () => ({
  calls: 0,
  tokens: 0,
  cached: 0,
  output: 0,
  reasoning: 0,
  activeMs: 0,
  checkerMs: 0,
})
const policyCosts = () => ({ stay: cost(), relay: cost(), blind: cost() })
type Cost = ReturnType<typeof cost>
export function add(c: Cost, e: Receipt) {
  const u = e.turn!.usage
  c.calls++
  c.tokens += u.totalTokens
  c.cached += u.cachedInputTokens
  c.output += u.outputTokens
  c.reasoning += u.reasoningOutputTokens
  c.activeMs += e.generationMs + e.checkMs
  c.checkerMs += e.checkMs
}
// The same writer identity, meter and Lean checks apply during live execution and replay.
export function observations(panel: string, isolateFirstCheck = false) {
  const seen = new Set<string>(),
    turns = new Set<string>()
  return (slot: Slot, t: Task, b: Charge, prior?: Receipt) => {
    const { role, effort } = slot,
      e = b.evidence,
      u = e.turn
    assert(!e.integrity && u && u.effort === effort && u.model === model)
    assert(/^[0-9a-f]{64}$/.test(u.turn) && /^[0-9a-f]{64}$/.test(u.thread) && !turns.has(u.turn))
    turns.add(u.turn)
    if (slot.format === 'rated' && e.proof) route.parse(e.route)
    else assert.equal(e.route, undefined)
    if (slot.format) assert.equal(u.schema, sha(JSON.stringify(formatSchema(slot.format))))
    if (role === 'stay') assert.equal(prior?.turn?.thread, u.thread)
    else assert(!seen.has(u.thread), 'Cross-branch thread reuse')
    seen.add(u.thread)
    validateTurn(u.usage, u.cumulative, role === 'stay' ? prior?.turn?.usage : undefined)
    assert.deepEqual(e.usage, {
      tokens: u.usage.totalTokens,
      output: u.usage.outputTokens,
      cached: u.usage.cachedInputTokens,
    })
    if (e.proof) assert(typeof e.note === 'string' && e.note.length <= 1000)
    const item = evaluate(t, b, panel, levels[effort].tokens, !!slot.format, isolateFirstCheck)
    return { item, e, role, effort }
  }
}
async function drive(
  tasks: Task[],
  scope: string,
  panel: string,
  can: (t: Task) => boolean,
  execute: (t: Task, slots: Slot[], r: ReturnType<typeof charge>) => Promise<Charge[]>,
  progress?: Environment['progress'],
) {
  const observe = observations(panel)
  const physical = cost(),
    byLevel = { medium: cost(), xhigh: cost() }
  const costs = { medium: policyCosts(), xhigh: policyCosts() }
  const rows: Result[] = []
  let stop: 'complete' | 'reserve' | 'low_yield' = 'complete'
  for (const [i, t] of tasks.entries()) {
    if (!can(t)) {
      stop = 'reserve'
      break
    }
    let at = 0
    const wave = async (slots: Slot[], prior?: Receipt) => {
      const bills = await execute(t, slots, charge(t, slots, scope, i, at))
      assert.equal(bills.length, slots.length)
      at += bills.length
      return bills.map((b, k) => {
        const { item, e, role, effort } = observe(slots[k], t, b, prior)
        add(physical, e)
        add(byLevel[effort], e)
        for (const s of strategies) if (role === 'probe' || role === s) add(costs[effort][s], e)
        return { status: item.status, evidence: e }
      })
    }
    const first = probes(t)
    const start = await wave(first)
    const result = {} as Record<Effort, Level>
    for (const [k, { effort }] of first.entries()) {
      const { status: probe, evidence } = start[k]
      const level: Level = { probe, repairs: null }
      if (probe === 'rejected') {
        const follow = repairs(t, effort, evidence)
        const scores = await wave(follow, evidence)
        level.repairs = Object.fromEntries(
          follow.map((s, j) => [s.role, scores[j].status]),
        ) as NonNullable<Level['repairs']>
      }
      result[effort] = level
    }
    rows.push({
      target: t.statementHash,
      source: t.stratum,
      medium: result.medium,
      xhigh: result.xhigh,
    })
    const medium = summary(rows, 'medium'),
      xhigh = summary(rows, 'xhigh')
    if (
      rows.length === study.checkpoint &&
      ((medium.triggered + xhigh.triggered < 3 && medium.direct === xhigh.direct) ||
        !rows.some((r) => Object.values(differences(r)).some(Boolean)))
    )
      stop = 'low_yield'
    progress?.({ n: rows.length, medium, xhigh, physical, stop: stop === 'complete' ? null : stop })
    if (stop === 'low_yield') break
  }
  const ratio = byLevel.medium.reasoning ? byLevel.xhigh.reasoning / byLevel.medium.reasoning : null
  return {
    stop,
    physical,
    byLevel,
    costs,
    rows,
    reasoningRatio: ratio,
    medium: summary(rows, 'medium'),
    xhigh: summary(rows, 'xhigh'),
    tests: stop === 'complete' && rows.length === study.size ? contrasts(rows) : null,
  }
}

export type Recheck = { source: string; out: { code: number; out: string } }
// The stopped journal remains immutable. A personally inspected, twice
// reproduced deterministic diagnostic can qualify the untouched suffix for
// a separate descriptive block. Never run the interrupted family again.
export async function inspectInterruption(
  tasks: Task[],
  events: Events,
  scope: string,
  panel: string,
  checks: Recheck[],
) {
  const first = events[0],
    held = events.at(-2),
    last = events.at(-1)
  assert(first?.kind === 'decision' && first.run === 'start')
  assert.deepEqual(first.detail, initial(tasks, scope, panel))
  assert(
    held?.kind === 'reserve' &&
      last?.kind === 'settle' &&
      !last.halt &&
      last.ticket === held.digest,
  )
  const index = Number(held.request.context.index)
  assert(Number.isInteger(index) && index >= study.checkpoint && index + 1 < tasks.length)
  const t = tasks[index],
    slots = probes(t)
  assert.equal(last.run, t.statementHash)
  assert.deepEqual(held.request, charge(t, slots, scope, index, 0))
  let pos = 1
  const prior = await drive(
    tasks.slice(0, index),
    scope,
    panel,
    () => true,
    async (_t, _slots, r) => {
      const a = events[pos++],
        b = events[pos++]
      assert(a.kind === 'reserve' && b.kind === 'settle' && !b.halt && b.ticket === a.digest)
      assert.deepEqual(a.request, r)
      assert.equal(b.run, r.run)
      assert(a.time >= events[pos - 3].time && b.time >= a.time)
      for (const c of b.charges as Charge[]) {
        const e = c.evidence
        assert(e.generationMs + e.checkMs <= b.time - a.time)
        if (e.memory)
          assert.deepEqual(memoryReceipt(e.memory.name, e.memory.events, a.time, b.time), e.memory)
      }
      return b.charges as Charge[]
    },
  )
  assert.equal(pos, events.length - 2)
  assert.equal(prior.stop, 'complete')
  assert.equal(prior.tests, null)
  assert.equal(last.charges.length, 2)
  assert.equal(checks.length, 2)
  const physical = { ...prior.physical }
  assert(held.time >= events[pos - 1].time && last.time >= held.time)
  assert(
    canStart({
      calls: caps.calls - physical.calls,
      tokens: caps.tokens - physical.tokens,
      seconds: caps.seconds - (held.time - first.time) / 1000,
    }),
  )
  for (const [i, b] of (last.charges as Charge[]).entries()) {
    const e = b.evidence,
      u = e.turn
    assert(u && u.effort === slots[i].effort && u.model === model)
    validateTurn(u.usage, u.cumulative)
    assert(
      b.tokens === u.usage.totalTokens &&
        b.tokens <= levels[u.effort].tokens &&
        e.usage?.tokens === b.tokens,
    )
    assert(e.generationMs + e.checkMs <= last.time - held.time)
    add(physical, e)
    if (i === 0) {
      assert.equal(evaluate(t, b, panel, levels[u.effort].tokens).status, 'rejected')
      continue
    }
    assert(e.fault === 'checker' && e.proof && !e.checks.length && !e.expired && !e.memory)
    const code = candidate(t, { kind: 'direct', proof: e.proof })
    assert.equal(checks[0].source, sha(code))
    assert.equal(checks[1].source, sha(code))
    assert.deepEqual(checks[0].out, checks[1].out)
    const v = boundedInspection(code, checks[0].out)
    assert(!v.ok && 'limit' in v && v.limit === 'nested.runtime.maxRecDepth')
  }
  assert(
    physical.calls <= caps.calls &&
      physical.tokens <= caps.tokens &&
      last.time - first.time <= caps.seconds * 1000,
  )
  return {
    prior,
    opening: {
      entries: events.length,
      tip: last.digest,
      started: first.time,
      used: index + 1,
      physical,
      source: checks[0].source,
      diagnostic: sha(checks[0].out.out),
    },
  }
}
type Opening = Awaited<ReturnType<typeof inspectInterruption>>['opening']
function block(tasks: Task[], events: Events, opening?: Opening) {
  if (!opening) return tasks
  const first = events[0],
    held = events[opening.entries - 2]
  assert(first.kind === 'decision' && first.time === opening.started && held.kind === 'reserve')
  assert.equal(Number(held.request.context.index) + 1, opening.used)
  assert.equal(events[opening.entries - 1]?.digest, opening.tip)
  assert.deepEqual(first.detail.targets, initial(tasks, '', '').targets)
  return tasks.slice(opening.used)
}

export async function conductStudy(
  tasks: Task[],
  db: BudgetLedger,
  scope: string,
  panel: string,
  io: Environment,
  opening?: Opening,
) {
  const history = db.events(campaign)
  assert.equal(history.length, opening?.entries ?? 0, 'Single use')
  const pool = block(tasks, history, opening)
  io.before()
  db.record(campaign, 'start', initial(tasks, scope, panel))
  const workers = new Map<Effort, Writer>()
  const clear = () => {
    for (const w of workers.values()) w.close()
    workers.clear()
  }
  try {
    const report = await drive(
      pool,
      scope,
      panel,
      (t) => {
        clear()
        return canStart(db.available(campaign, t.statementHash, caps, caps))
      },
      (t, slots, request) => dispatch(db, io, workers, t, slots, request, panel),
      io.progress,
    )
    const tip = db.record(campaign, 'end', report)
    return { ...report, tip }
  } finally {
    clear()
  }
}

export async function auditStudy(
  tasks: Task[],
  all: Events,
  scope: string,
  panel: string,
  opening?: Opening,
) {
  const pool = block(tasks, all, opening)
  const events = all.slice(opening?.entries ?? 0)
  const first = events[0],
    end = events.at(-1)
  assert(
    first?.kind === 'decision' &&
      first.run === 'start' &&
      end?.kind === 'decision' &&
      end.run === 'end',
    'Incomplete study',
  )
  assert.deepEqual(initial(tasks, scope, panel), first.detail)
  let calls = 0,
    tokens = 0,
    i = 1
  const left = (time: number) => ({
    calls: caps.calls - calls - (opening?.physical.calls ?? 0),
    tokens: caps.tokens - tokens - (opening?.physical.tokens ?? 0),
    seconds: caps.seconds - (time - (opening?.started ?? first.time)) / 1000,
  })
  let start = 0
  const seen = new Set<string>()
  const report = await drive(
    pool,
    scope,
    panel,
    () => {
      start = events[i].time
      if (i === events.length - 1) return canStart(left(start))
      assert(canStart(left(start)))
      return true
    },
    async (_t, _slots, r) => {
      const a = events[i++],
        b = events[i++]
      assert(a.kind === 'reserve' && b.kind === 'settle' && !b.halt)
      assert.deepEqual(a.request, r)
      assert.equal(b.ticket, a.digest)
      assert.equal(b.run, r.run)
      assert(
        a.time >= events[i - 3].time && b.time >= a.time && b.time <= start + reserveSeconds * 1000,
      )
      const balance = left(a.time)
      assert(
        balance.seconds >= r.minSeconds &&
          balance.calls >= r.width &&
          balance.tokens >= r.width * r.perCallTokens,
      )
      assert((start + reserveSeconds * 1000 - a.time) / 1000 >= r.minSeconds)
      const bills = b.charges as Charge[]
      for (const bill of bills) {
        const e = bill.evidence
        assert(bill.tokens && e.generationMs + e.checkMs <= b.time - a.time)
        if (e.memory) {
          assert(!seen.has(e.memory.name))
          seen.add(e.memory.name)
          assert.deepEqual(memoryReceipt(e.memory.name, e.memory.events, a.time, b.time), e.memory)
        }
        calls++
        tokens += bill.tokens
      }
      return bills
    },
  )
  assert.equal(i, events.length - 1)
  assert.deepEqual(report, end.detail)
  assert.equal(report.physical.calls, calls)
  assert.equal(report.physical.tokens, tokens)
  const budget = left(end.time)
  assert(
    budget.calls >= 0 &&
      budget.tokens >= 0 &&
      budget.seconds >= 0 &&
      end.time >= events[i - 1].time,
  )
  return { ...report, tip: end.digest, wallMs: end.time - first.time }
}
