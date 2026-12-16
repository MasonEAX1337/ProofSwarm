import assert from 'node:assert/strict'
import { conflict, hash } from '../../benchmarks/minif2f/panel.ts'
import { meter } from '../../benchmarks/minif2f/threads.ts'
import type { BudgetLedger } from '../forecast/ledger.ts'
import {
  allowance,
  drive,
  key,
  reconstruct,
  sharedReserveSeconds,
  type IO,
  type Plan,
} from './capability.ts'

export const batchId = 'scaling-01'
const profiles = ['standard', 'extended', 'small'] as const
export type Cell = { id: string; tier: (typeof profiles)[number]; plan: Plan }
export function schedule(plans: Plan[]) {
  assert.equal(plans.length, 3)
  const lanes = plans.map((p, i) => {
    assert(p.controls && !plans.slice(0, i).some((q) => conflict(p.target, q.target)))
    assert.equal(p.history, plans[0].history)
    assert.equal(p.policy, plans[0].policy)
    assert.deepEqual(p.environment, plans[0].environment)
    return profiles.map((_, j) => {
      const tier = profiles[(i + j) % 3]
      return {
        id: batchId + '-' + (i + 1) + '-' + tier,
        tier,
        plan: { ...p, sharedVerifier: true as const, caps: allowance(tier) },
      }
    })
  })
  // Each reservation spends from exactly one of nine non-transferable envelopes.
  const limits = { calls: 288, tokens: 13500000, seconds: 129600 }
  for (const k of ['calls', 'tokens'] as const)
    assert.equal(
      lanes.flat().reduce((n, c) => n + c.plan.caps[k], 0),
      limits[k],
    )
  return { lanes, limits }
}
export type Batch = ReturnType<typeof schedule>
type Run = ReturnType<typeof reconstruct>
function validate(b: Batch) {
  assert.deepEqual(b, schedule(b.lanes.map((l) => l[0].plan)))
}
function ordinary(r: Run) {
  return ['verified', 'stalled', 'insufficient_reserve', 'budget_spent'].includes(r.status)
}
// A larger allowance can matter before raw usage passes the lower ceiling.
// Replay the reserve check at each dispatch, including time spent in the verifier queue.
export function past(db: BudgetLedger, id: string, r: Run, tier: 'small' | 'standard') {
  if (r.tokens === null || r.ended === null || !ordinary(r)) return null
  const caps = allowance(tier)
  if (r.ended - r.started > caps.seconds * 1000 || r.tokens > caps.tokens || r.calls > caps.calls)
    return true
  let spent = 0
  for (const event of db.events(id)) {
    if (event.kind === 'settle') spent += event.charges[0].tokens!
    if (
      event.kind === 'reserve' &&
      (spent + event.request.perCallTokens > caps.tokens ||
        event.time - r.started + event.request.minSeconds * 1000 > caps.seconds * 1000)
    )
      return true
  }
  return false
}
function snapshot(db: BudgetLedger) {
  const [first] = db.events(batchId)
  assert(first?.kind === 'decision')
  const batch = first.detail.batch as Batch
  validate(batch)
  assert.equal(first.detail.scope, hash(batch))
  const runs = batch.lanes.flatMap((lane) => {
    const out: {
      id: string
      tier: Cell['tier']
      r: Run
      pastSmall: boolean | null
      pastStandard: boolean | null
    }[] = []
    for (const c of lane) {
      if (!db.events(c.id).length) continue
      assert.equal(lane[out.length].id, c.id)
      const r = reconstruct(db, c.id)
      assert.deepEqual(r.plan, c.plan)
      const previous = out.at(-1)?.r
      if (previous)
        assert(ordinary(previous) && previous.ended !== null && previous.ended <= r.started)
      assert(first.time <= r.started)
      out.push({
        id: c.id,
        tier: c.tier,
        r,
        pastSmall: past(db, c.id, r, 'small'),
        pastStandard: past(db, c.id, r, 'standard'),
      })
    }
    return out
  })
  return { batch, started: first.time, runs }
}
type Report = ReturnType<typeof snapshot> & { ended: number | null; halt: string | null }
export function summarize(report: Report) {
  const { batch, started, ended, halt, runs } = report
  const total = (k: 'tokens' | 'reasoning' | 'output' | 'cached') =>
    runs.some(({ r }) => r[k] === null) ? null : runs.reduce((n, { r }) => n + r[k]!, 0)
  const status = ended === null ? 'open' : halt ? 'halted' : 'complete'
  const calls = runs.reduce((n, { r }) => n + r.calls, 0)
  const known = runs.reduce((n, { r }) => n + r.known, 0)
  const tokens = total('tokens')
  if (status === 'complete') {
    assert.equal(runs.length, 9)
    assert(runs.every(({ r }) => ordinary(r)))
    assert(tokens !== null && tokens <= batch.limits.tokens && calls <= batch.limits.calls)
    assert(ended !== null && ended - started <= batch.limits.seconds * 1000)
    const threads = new Map<string, string>(),
      turns = new Set<string>(),
      workers = new Set<string>()
    for (const { r, id } of runs)
      for (const s of r.steps) {
        const { thread, turn } = s.answer
        assert(
          thread &&
            turn &&
            !turns.has(turn) &&
            (!threads.has(thread) || threads.get(thread) === id),
        )
        threads.set(thread, id)
        turns.add(turn)
        for (const v of [s.check, s.replay])
          if (v) {
            assert(!workers.has(v.worker))
            workers.add(v.worker)
          }
      }
  }
  return {
    status,
    halt,
    started,
    ended,
    calls,
    known,
    tokens,
    reasoning: total('reasoning'),
    cached: total('cached'),
    output: total('output'),
    runs: runs.map(({ id, tier, r, pastSmall, pastStandard }) => ({
      id,
      tier,
      pastSmall,
      pastStandard,
      target: r.plan.target.id,
      status: r.status,
      calls: r.calls,
      tokens: r.tokens,
      reasoning: r.reasoning,
      cached: r.cached,
      output: r.output,
      elapsedMs: r.ended === null ? null : r.ended - r.started,
      digest: r.digest,
    })),
  }
}
export function readBatch(db: BudgetLedger): Report {
  const [_, end, ...extra] = db.events(batchId)
  assert.equal(extra.length, 0)
  const state = snapshot(db)
  if (!end) return { ...state, ended: null, halt: null }
  assert(end.kind === 'decision')
  const result = {
    ...state,
    ended: end.detail.ended as number,
    halt: end.detail.halt as string | null,
  }
  assert(
    result.ended <= end.time &&
      state.runs.every(({ r }) => r.ended !== null && r.ended <= result.ended),
  )
  assert.equal(hash(summarize(result)), end.detail.digest)
  return result
}
type Writer = { write: IO['write']; close: () => void }
export async function executeBatch(
  db: BudgetLedger,
  batch: Batch,
  open: (cell: Cell, admit: () => void) => Writer,
  lean: Pick<IO, 'check' | 'diagnose'>,
) {
  validate(batch)
  for (const id of [batchId, key, ...batch.lanes.flat().map((c) => c.id)])
    assert.equal(db.events(id).length, 0, 'Prior binding')
  db.record(batchId, batchId, { batch, scope: hash(batch) })
  const deadline = db.events(batchId)[0].time + batch.limits.seconds * 1000
  let halt: string | null = null
  const stop = (reason: string) => {
    halt ??= reason
  }
  const admit = () => {
    if (db.now() + sharedReserveSeconds * 1000 > deadline) stop('deadline')
    assert(!halt, 'Batch halted')
  }
  let queue = Promise.resolve()
  function serial<T>(job: () => Promise<T>) {
    const p = queue.then(job)
    queue = p.then(
      () => {},
      () => stop('verifier'),
    )
    return p
  }
  const threads = new Map<string, string>()
  const turns = new Set<string>()
  async function lane(cells: Cell[]) {
    try {
      for (const c of cells) {
        if (halt) return
        admit()
        const w = open(c, admit)
        let spent = 0
        try {
          const r = await drive(
            db,
            c.plan,
            {
              async write(prompt, reset) {
                try {
                  const a = await w.write(prompt, reset)
                  if (!meter.safeParse(a.usage).success) stop('usage_unknown')
                  else if ((spent += a.usage!.totalTokens) > c.plan.caps.tokens) stop('overrun')
                  if (a.fault) stop('writer')
                  if (a.thread && a.turn) {
                    if (
                      (threads.has(a.thread) && threads.get(a.thread) !== c.id) ||
                      turns.has(a.turn)
                    ) {
                      stop('writer_identity')
                      return { usage: a.usage, fault: 'writer_identity' }
                    }
                    threads.set(a.thread, c.id)
                    turns.add(a.turn)
                  }
                  return a
                } catch (e) {
                  stop('usage_unknown')
                  throw e
                }
              },
              check: (code) => serial(() => lean.check(code)),
              diagnose: (...args) => serial(() => lean.diagnose(...args)),
            },
            c.id,
            admit,
          )
          if (!ordinary(r)) stop(r.status)
        } finally {
          w.close()
        }
      }
    } catch {
      stop('infrastructure')
    }
  }
  await Promise.all(batch.lanes.map(lane))
  const ended = db.now()
  if (ended > deadline) stop('deadline')
  const report = { ...snapshot(db), ended, halt }
  const digest = hash(summarize(report))
  db.record(batchId, batchId, { ended, halt, digest })
  return readBatch(db)
}
