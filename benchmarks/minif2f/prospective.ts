import assert from 'node:assert/strict'
import { z } from 'zod'
import { sha, versions } from '../../verifier/official/pins.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { audited, InferenceFault } from '../../server/adapters.ts'
import { decodeProof } from '../../server/proofs.ts'
import { contestWorkerHash, memoryReceipt, WorkerMemoryLimit } from '../../server/mathlib.ts'
import { prompt, type Job } from './comparison.ts'
import { type Task } from './panel.ts'
import { candidate, declarationTimeout, type LimitRecord } from './verify.ts'
import { boundary, decide, results, pathProbability, type Outcome, type Row } from './evidence.ts'

export const settings = {
  campaign: 'fresh-contest-v1',
  model: 'gpt-6-astra',
  effort: 'medium',
  caps: { calls: 180, tokens: 2400000, seconds: 10800 },
  perCall: 30000,
  generationMs: 420000,
  checkerMs: 120000,
  reserveSeconds: 1650,
  phaseSeconds: [690, 930],
  boundary,
  minimumGain: 0.05,
  groups: 2,
  yieldCheck: 24,
  minimumRejections: 3,
} as const
const { campaign, caps, perCall } = settings
export type Verdict = {
  sites?: import('./diagnostic-localization.ts').ErrorSite[]
  ok: boolean
  target: string
  panel: string
  source: string
  log: string
  receipt?: unknown
  limit?: string
}
type Usage = { tokens?: number; cached?: number; output?: number }
export type IO = {
  before: () => void
  generate: (text: string, ms: number) => Promise<{ response: string; metadata: Usage }>
  check: (task: Task, proof: string, ms: number) => Promise<Verdict>
  progress?: (info: object) => void
}
type Evidence = {
  proof: string | null
  usage: Usage | null
  generationMs: number
  checkMs: number
  checks: Verdict[]
  expired?: boolean
  checkerUnknown?: { source: string }
  declarationLimit?: LimitRecord
  outputLimit?: { stream: 'stdout'; bytes: number; source: string }
  memory?: WorkerMemoryLimit['receipt']
  fault?: string
}
export type Bill = { tokens: number | null; evidence: Evidence }
type Item = { status: Outcome; tokens: number; ms: number; proof: string | null; log: string }
type Role = 'probe' | 'retry' | 'handoff'
type Offer = { task: Task; roles: Role[]; texts: string[]; index: number }
type Events = ReturnType<BudgetLedger['events']>
const offered = (task: Task, index: number, prior?: Item): Offer => {
  const roles: Role[] = prior ? ['retry', 'handoff'] : ['probe']
  if (prior && parseInt(sha(campaign + '|' + task.statementHash)[0], 16) % 2 === 1) roles.reverse()
  const texts = roles.map((role) => {
    const job: Job = { task, role }
    if (role === 'handoff') {
      assert(prior?.status === 'rejected' && prior.proof)
      job.parent = { ...prior, ok: false, role: 'probe' }
    }
    return prompt(job)
  })
  return { task, index, roles, texts }
}
function charge(o: Offer, digest: string) {
  const at = o.roles.length - 1
  return {
    campaign,
    run: o.task.statementHash,
    scope: digest,
    at,
    caps,
    runCaps: { calls: 3, tokens: perCall * 3, seconds: settings.reserveSeconds },
    width: o.roles.length,
    perCallTokens: perCall,
    minSeconds: at ? settings.phaseSeconds[1] : settings.reserveSeconds,
    context: { index: o.index, roles: o.roles, prompts: o.texts.map((t) => sha(t)) },
  }
}
function canPay(balance: { calls: number; tokens: number; seconds: number }) {
  return (
    balance.calls >= 3 &&
    balance.tokens >= 3 * perCall &&
    balance.seconds >= settings.reserveSeconds
  )
}
export function evaluate(
  t: Task,
  b: Bill,
  panel: string,
  limit: number = perCall,
  allowOutputLimit = false,
  isolateFirstCheck = false,
): Item {
  const e = b.evidence
  assert(!e.fault)
  const tokens = z.int().positive().parse(b.tokens)
  assert.equal(tokens, e.usage?.tokens)
  assert(tokens <= limit && e.generationMs >= 0 && e.checkMs >= 0)
  const item = { proof: e.proof, tokens, ms: e.generationMs + e.checkMs, log: '' }
  if (e.checkerUnknown !== undefined) {
    assert(
      isolateFirstCheck &&
        e.proof &&
        !e.checks.length &&
        !e.expired &&
        !e.memory &&
        !e.declarationLimit &&
        !e.outputLimit,
    )
    assert.deepEqual(e.checkerUnknown, {
      source: sha(candidate(t, { kind: 'direct', proof: e.proof })),
    })
    return { ...item, status: 'checker_unknown' }
  }
  if (e.declarationLimit) {
    assert(
      allowOutputLimit && e.proof && !e.expired && !e.memory && !e.outputLimit && !e.checks.length,
    )
    const code = candidate(t, { kind: 'direct', proof: e.proof })
    const record = declarationTimeout(code, e.declarationLimit)
    assert(record)
    assert.deepEqual(e.declarationLimit, record)
    return { ...item, status: 'declaration_limit' }
  }
  if (e.outputLimit) {
    assert(allowOutputLimit && e.proof && !e.expired && !e.memory && !e.checks.length)
    assert.deepEqual(e.outputLimit, {
      stream: 'stdout',
      bytes: 2 ** 20,
      source: sha(candidate(t, { kind: 'direct', proof: e.proof })),
    })
    return { ...item, status: 'output_limit' }
  }
  if (e.memory) {
    assert(e.proof && !e.expired && !e.checks.length)
    assert.deepEqual(
      memoryReceipt(e.memory.name, e.memory.events, 0, Number.MAX_SAFE_INTEGER),
      e.memory,
    )
    return { ...item, status: 'memory' }
  }
  if (e.proof === null || e.expired) {
    assert(!e.checks.length)
    if (e.expired) assert(e.proof && e.checkMs >= settings.checkerMs)
    return { ...item, status: e.expired ? 'expired' : 'invalid' }
  }
  const source = sha(candidate(t, { kind: 'direct', proof: e.proof }))
  const v = e.checks[0]
  assert(v.target === t.statementHash && v.source === source && v.panel === panel && v.log.trim())
  if (!v.ok) {
    assert.equal(e.checks.length, 1)
    assert(!v.receipt)
    return { ...item, status: 'rejected', log: v.log }
  }
  assert(!v.limit && audited(v.log, 'candidate'))
  assert.deepEqual(v.receipt, {
    kind: 'miniF2F',
    source,
    worker: contestWorkerHash,
    pins: versions,
    audit: v.log,
  })
  assert.equal(e.checks.length, 2)
  assert.deepEqual(v, e.checks[1])
  return { ...item, status: 'verified', log: v.log }
}
async function generate(io: IO, text: string, clock: () => number): Promise<Bill> {
  const start = clock()
  const evidence: Evidence = { proof: null, usage: null, generationMs: 0, checkMs: 0, checks: [] }
  let tokens: number | null = null
  try {
    const answer = await io.generate(text, settings.generationMs)
    evidence.usage = answer.metadata
    tokens = z.int().positive().parse(answer.metadata.tokens)
    if (tokens > perCall) evidence.fault = 'token_overrun'
    else {
      try {
        evidence.proof = decodeProof(answer.response).tactic
      } catch {
        /* Consume invalid proposal without retaining unsafe output. */
      }
    }
  } catch (error) {
    evidence.fault = error instanceof InferenceFault ? error.category : 'provider_or_meter'
    if (error instanceof InferenceFault) tokens = error.meter?.tokens ?? null
  }
  evidence.generationMs = clock() - start
  return { tokens, evidence }
}
// Reserve both retry calls atomically. They use independent ephemeral CLI
// sessions. The verifier runs one container at a time in sealed order.
async function dispatch(o: Offer, io: IO, db: BudgetLedger, digest: string, panel: string) {
  io.before()
  const ticket = db.reserve(charge(o, digest))
  const now = () => db.now()
  const bills = await Promise.all(o.texts.map((x) => generate(io, x, now)))
  for (const b of bills) {
    const e = b.evidence
    if (bills.some((x) => x.evidence.fault) || !e.proof) continue
    const proof = e.proof
    const check = async () => {
      assert(ticket.deadline - now() > settings.checkerMs, 'Insufficient verifier reserve')
      return io.check(o.task, proof, settings.checkerMs)
    }
    const start = now()
    try {
      const result = await check()
      e.checks.push(result)
      if (result.ok) e.checks.push(await check())
    } catch (error) {
      if (error instanceof WorkerMemoryLimit && !e.checks.length) e.memory = error.receipt
      else if (
        error instanceof Error &&
        error.message === 'Worker timed out' &&
        now() - start >= settings.checkerMs &&
        !e.checks.length
      )
        e.expired = true
      else e.fault = e.checks.length ? 'replay' : 'worker'
    }
    e.checkMs = now() - start
    try {
      evaluate(o.task, b, panel)
    } catch {
      e.fault ??= 'audit'
    }
  }
  const settled = db.settle(ticket, bills)
  const fault = settled.reason ?? bills.find((b) => b.evidence.fault)?.evidence.fault
  if (fault) throw Error('Stopped after settlement: ' + fault)
  return bills
}
const empty = () => ({ calls: 0, ms: 0, tokens: 0 })
type Balance = ReturnType<typeof empty>
function add(a: Balance, item: Item) {
  a.calls++
  a.ms += item.ms
  a.tokens += item.tokens
}
function startRecord(tasks: Task[], digest: string, panel: string) {
  assert(tasks.length > 0 && tasks.length <= 78)
  assert.equal(new Set(tasks.map((t) => t.family)).size, tasks.length)
  assert.equal(new Set(tasks.map((t) => t.statementHash)).size, tasks.length)
  return {
    digest,
    panel,
    settings,
    targets: tasks.map((t, i) => ({ target: t.statementHash, first: sha(offered(t, i).texts[0]) })),
  }
}
async function drive(
  tasks: Task[],
  panel: string,
  fund: (i: number) => boolean,
  ask: (o: Offer) => Promise<Bill[]>,
  progress?: IO['progress'],
) {
  const rows: Row[] = []
  const retry = empty(),
    handoff = empty(),
    physical = empty()
  let stop: string = 'exhausted'
  for (const [index, t] of tasks.entries()) {
    if (!fund(index)) {
      stop = 'reserve'
      break
    }
    const get = async (prior?: Item) => {
      const o = offered(t, index, prior)
      const charges = await ask(o)
      assert.equal(charges.length, o.roles.length)
      const items: Partial<Record<Role, Item>> = {}
      charges.forEach((b, k) => {
        const role = o.roles[k],
          item = evaluate(t, b, panel)
        add(physical, item)
        if (role !== 'retry') add(handoff, item)
        if (role !== 'handoff') add(retry, item)
        items[role] = item
      })
      return items
    }
    const first = (await get()).probe!
    const row: Row = {
      target: t.statementHash,
      stratum: t.stratum,
      probe: first.status,
      retry: null,
      handoff: null,
    }
    if (first.status === 'rejected') {
      const attempts = await get(first)
      row.retry = attempts.retry!.status
      row.handoff = attempts.handoff!.status
    }
    rows.push(row)
    const decision = decide(rows, tasks.length)
    const s = results(rows)
    progress?.({
      screened: s.screened,
      triggered: s.triggered,
      differences: s.differences,
      physical,
      decision,
    })
    if (decision) {
      stop = decision
      break
    }
  }
  const stats = results(rows)
  return {
    stop,
    eligible: tasks.length,
    stats,
    retry,
    handoff,
    physical,
    rows,
    twoSidedRiskBound: pathProbability(0.5),
    decision: stop === 'retry' || stop === 'handoff' ? stop : 'inconclusive',
  }
}
type Opening = {
  tip: string
  entries: number
  seen: number
  calls: number
  tokens: number
  started: number
  memory: WorkerMemoryLimit['receipt']
}

// A distinct, prospectively sealed study can use the untouched suffix only
// after a confirmed memory kill before the first statistical look. No
// inference, credit, or refund is ever issued for the interrupted pair.
export function quarantine(
  tasks: Task[],
  events: Events,
  digest: string,
  panel: string,
  evidence: string,
): Opening {
  const first = events[0]
  assert(first?.kind === 'decision' && first.run === 'start')
  assert.deepEqual(first.detail, startRecord(tasks, digest, panel))
  let calls = 0,
    tokens = 0,
    index = 0,
    prior: Item | undefined
  const rows: Row[] = []
  for (let i = 1; i < events.length; i += 2) {
    const held = events[i],
      settled = events[i + 1]
    assert(held.kind === 'reserve' && settled?.kind === 'settle' && !settled.halt)
    assert(held.time >= events[i - 1].time && settled.time >= held.time)
    const task = tasks[index],
      o = offered(task, index, prior)
    assert.deepEqual(held.request, charge(o, digest))
    assert.equal(settled.ticket, held.digest)
    assert.equal(settled.run, task.statementHash)
    assert.equal(settled.charges.length, o.roles.length)
    const bills = settled.charges as Bill[]
    for (const b of bills) {
      assert(b.tokens && b.tokens === b.evidence.usage?.tokens && b.tokens <= perCall)
      assert(!b.evidence.memory && b.evidence.generationMs >= 0 && b.evidence.checkMs >= 0)
      assert(b.evidence.generationMs + b.evidence.checkMs <= settled.time - held.time)
      calls++
      tokens += b.tokens
    }
    assert(
      calls <= caps.calls &&
        tokens <= caps.tokens &&
        settled.time - first.time <= caps.seconds * 1000,
    )
    if (i + 2 === events.length) {
      assert(prior && bills.length === 2 && bills[0].evidence.fault === 'worker')
      assert(!bills[1].evidence.fault && bills[1].evidence.checkMs === 0)
      assert(
        bills.every((b) => b.evidence.proof && !b.evidence.checks.length && !b.evidence.expired),
      )
      const name = evidence.trim().split(' ')[2]
      const memory = memoryReceipt(
        name,
        evidence,
        held.time + Math.max(...bills.map((b) => b.evidence.generationMs)),
        settled.time,
      )
      assert(memory && memory.events === evidence.trim(), 'Missing memory evidence')
      assert(index + 1 < tasks.length)
      return {
        tip: settled.digest,
        entries: events.length,
        seen: index + 1,
        calls,
        tokens,
        started: first.time,
        memory,
      }
    }
    const items = bills.map((b) => evaluate(task, b, panel))
    if (!prior && items[0].status === 'rejected') {
      prior = items[0]
      continue
    }
    rows.push({
      target: task.statementHash,
      stratum: task.stratum,
      probe: prior?.status ?? items[0].status,
      retry: items[o.roles.indexOf('retry')]?.status ?? null,
      handoff: items[o.roles.indexOf('handoff')]?.status ?? null,
    })
    assert(!decide(rows, tasks.length) && results(rows).differences < 7, 'Prior decision or look')
    prior = undefined
    index++
  }
  throw Error('Expected interrupted pair')
}

function checkSuffix(tasks: Task[], events: Events, opening: Opening) {
  const first = events[0]
  assert(first?.kind === 'decision' && first.run === 'start' && first.time === opening.started)
  assert.equal(events[opening.entries - 1]?.digest, opening.tip)
  assert(Array.isArray(first.detail.targets))
  assert.deepEqual(
    first.detail.targets.slice(opening.seen),
    tasks.map((t) => ({ target: t.statementHash, first: sha(offered(t, 0).texts[0]) })),
  )
}

export async function conduct(
  tasks: Task[],
  db: BudgetLedger,
  digest: string,
  panel: string,
  io: IO,
  opening?: Opening,
) {
  const previous = db.events(campaign)
  assert.equal(previous.length, opening?.entries ?? 0, 'Already started')
  if (opening) checkSuffix(tasks, previous, opening)
  const start = startRecord(tasks, digest, panel)
  io.before()
  db.record(campaign, 'start', start)
  const result = await drive(
    tasks,
    panel,
    (i) => canPay(db.available(campaign, tasks[i].statementHash, caps, caps)),
    (o) => dispatch(o, io, db, digest, panel),
    io.progress,
  )
  const tip = db.record(campaign, 'end', result)
  return { ...result, tip }
}
export async function reconstruct(
  tasks: Task[],
  all: Events,
  digest: string,
  panel: string,
  opening?: Opening,
) {
  if (opening) checkSuffix(tasks, all, opening)
  const events = all.slice(opening?.entries ?? 0)
  const seenContainers = new Set<string>()
  const first = events[0],
    end = events.at(-1)
  assert(
    first?.kind === 'decision' &&
      first.run === 'start' &&
      end?.kind === 'decision' &&
      end.run === 'end',
    'Incomplete study',
  )
  assert.deepEqual(first.detail, startRecord(tasks, digest, panel))
  let i = 1,
    calls = 0,
    tokens = 0
  const remaining = (time: number) => ({
    calls: caps.calls - calls - (opening?.calls ?? 0),
    tokens: caps.tokens - tokens - (opening?.tokens ?? 0),
    seconds: caps.seconds - (time - (opening?.started ?? first.time)) / 1000,
  })
  const data = await drive(
    tasks,
    panel,
    () => {
      if (i === events.length - 1) return !canPay(remaining(end.time)) ? false : true
      assert(canPay(remaining(events[i].time)))
      return true
    },
    async (o) => {
      const held = events[i++],
        settled = events[i++]
      assert(held.kind === 'reserve' && settled.kind === 'settle' && !settled.halt)
      assert.deepEqual(held.request, charge(o, digest))
      assert.equal(settled.ticket, held.digest)
      assert.equal(settled.run, held.request.run)
      assert.equal(held.request.width, settled.charges.length)
      assert(held.time >= events[i - 3].time && settled.time >= held.time)
      const b = remaining(held.time)
      assert(
        b.seconds >= held.request.minSeconds &&
          b.tokens >= o.roles.length * perCall &&
          b.calls >= o.roles.length,
      )
      const bills = settled.charges as Bill[]
      calls += bills.length
      for (const bill of bills) {
        const mem = bill.evidence.memory
        if (mem) {
          assert(opening && !seenContainers.has(mem.name))
          assert.deepEqual(memoryReceipt(mem.name, mem.events, held.time, settled.time), mem)
          seenContainers.add(mem.name)
        }
        assert(
          bill.tokens &&
            bill.evidence.generationMs + bill.evidence.checkMs <= settled.time - held.time,
        )
        tokens += bill.tokens
      }
      return bills
    },
  )
  assert.equal(i, events.length - 1)
  assert.equal(data.physical.calls, calls)
  assert.equal(data.physical.tokens, tokens)
  assert.deepEqual(end.detail, data)
  const wallMs = end.time - first.time
  const left = remaining(end.time)
  assert(left.seconds >= 0 && left.calls >= 0 && left.tokens >= 0 && end.time >= events[i - 1].time)
  return { ...data, tip: end.digest, wallMs }
}
