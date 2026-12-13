// One physical common prefix per target. Immutable ledger entries fund each actual request.
import assert from 'node:assert/strict'
import { z } from 'zod'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { audited, InferenceFault } from '../../server/adapters.ts'
import { decodeProof } from '../../server/proofs.ts'
import { contestWorkerHash } from '../../server/mathlib.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { candidate, type Submission } from './verify.ts'
import {
  config,
  play,
  prompt,
  summary,
  type Job,
  type Observation,
  type Pair,
} from './comparison.ts'
import { type Task } from './panel.ts'
import lock from './panel.lock.json' with { type: 'json' }

type Verdict = {
  ok: boolean
  solved: boolean
  stage: Submission['kind']
  target: string
  panel: string
  log: string
  limit?: string
  source?: string
  receipt?: unknown
}
export type IO = {
  before: () => void
  generate: (
    prompt: string,
    ms: number,
  ) => Promise<{ response: string; metadata: { tokens?: number } }>
  check: (task: Task, sub: Submission, ms: number) => Promise<Verdict>
  notify?: (value: ReturnType<typeof summary>) => void
}
const { caps, slot, campaign } = config
const cost = (t: Task) => (t.induction ? 5 : 3)
const identify = (job: Job) => ({
  target: job.task.statementHash,
  role: job.role,
  prompt: sha(prompt(job)),
})
const runKey = (job: Job) => job.task.statementHash + '-' + job.role
type Evidence = { proof: string | null; checks: Verdict[]; generateMs: number; usage: object }
type Check = (sub: Submission) => Promise<Verdict>

// Both live and offline paths reconstruct the exact source of every stage,
// including the combined final. Failed helper checks cannot become solves.
async function evaluate(job: Job, proof: string | null, next: Check) {
  if (proof === null) return { ok: false, log: 'invalid tactic format' }
  const t = job.task
  const check = async (sub: Submission) => {
    const source = sha(candidate(t, sub))
    const v = await next(sub)
    assert.equal(v.target, t.statementHash)
    assert.equal(v.panel, lock.digest)
    assert.equal(v.stage, sub.kind)
    assert.equal(v.solved, v.ok && (sub.kind === 'direct' || sub.kind === 'combine'))
    assert(v.log.trim())
    if (v.limit) {
      assert(!v.ok && ['runtime.maxRecDepth', 'runtime.maxHeartbeats'].includes(v.limit))
      assert.equal(v.source, source)
    }
    if (v.ok) {
      assert(audited(v.log, 'candidate'))
      assert.deepEqual(v.receipt, {
        kind: 'miniF2F',
        source,
        worker: contestWorkerHash,
        pins: versions,
        audit: v.log,
      })
    } else assert(!v.receipt)
    return v
  }
  const sub: Submission = {
    kind: job.role === 'step' || job.role === 'base' ? job.role : 'direct',
    proof,
  }
  const initial = await check(sub)
  if (!initial.ok || job.role === 'base') return { ok: initial.ok, log: initial.log }
  let final = initial
  if (job.role === 'step') {
    assert(job.parent?.ok && job.parent.role === 'base' && job.parent.proof)
    const combined = { kind: 'combine', base: job.parent.proof, step: proof } as const
    final = await check(combined)
    assert(final.solved, 'Assembly failed after both accepted helpers')
    assert.deepEqual(await check(combined), final, 'Assembly replay mismatch')
    for (const side of ['base', 'step'] as const) {
      const removed = await check({ ...combined, [side]: 'skip' })
      assert(!removed.ok && /unsolved goals/.test(removed.log), 'Deletion control failed')
    }
  } else assert.deepEqual(await check(sub), initial, 'Replay mismatch')
  return { ok: final.solved, log: final.log }
}
const receipt = (r: Observation) => ({
  role: r.role,
  ok: r.ok,
  tokens: r.tokens,
  ms: r.ms,
  format: r.proof !== null,
})
export type Amendment = {
  priorTip: string
  git: string
  original: string
  confirmation: Verdict
  repeat: Verdict
}
const report = (rows: Pair[], note?: Amendment) => ({
  stats: note ? { ...summary(rows), advance: false } : summary(rows),
  ...(note
    ? { exploratory: true, stopped: summary(rows.slice(0, 3)), remaining: summary(rows.slice(3)) }
    : {}),
  pairs: rows.map(({ calls, ...rest }) => ({ ...rest, calls: calls.map(receipt) })),
})
const preamble = (tasks: Task[], digest: string) => ({
  digest,
  targets: tasks.map((t) => t.statementHash),
  config,
})
function capacity(calls: number, tokens: number, seconds: number, t: Task) {
  assert(
    calls >= cost(t) && tokens >= cost(t) * slot.tokens && seconds >= cost(t) * slot.seconds,
    'Insufficient matched block reserve',
  )
}

export type Events = ReturnType<BudgetLedger['events']>
export class Unresolved extends Error {}
export function replay(events: Events, digest: string, note?: Amendment, terminal?: string) {
  const start = events[0]
  let i = 1,
    total = 0,
    count = 0
  const ask = async (job: Job) => {
    const held = events[i++],
      settled = events[i++]
    assert(held.kind === 'reserve' && settled.kind === 'settle' && !settled.halt)
    assert.deepEqual(held.request, {
      campaign,
      run: runKey(job),
      scope: digest,
      at: 0,
      width: 1,
      caps,
      runCaps: slot,
      perCallTokens: slot.tokens,
      minSeconds: slot.seconds,
      context: identify(job),
    })
    assert.equal(settled.ticket, held.digest)
    assert.equal(settled.run, runKey(job))
    assert.equal(settled.charges.length, 1)
    const charge = settled.charges[0],
      e = { ...charge.evidence } as Evidence
    const tokens = z.int().positive().parse(charge.tokens)
    assert.equal(z.object({ tokens: z.int().positive() }).parse(e.usage).tokens, tokens)
    const ms = settled.time - held.time
    assert(
      ms >= e.generateMs && e.generateMs >= 0 && ms <= slot.seconds * 1000 && tokens <= slot.tokens,
    )
    assert(++count <= caps.calls && total + slot.tokens <= caps.tokens)
    total += tokens
    if (terminal && settled.digest === terminal) {
      assert(e.proof && e.checks.length === 0 && ms - e.generateMs >= config.checkMs)
      assert(
        charge.evidence?.fault === 'checker_deadline' ||
          (note && charge.evidence?.fault === 'checker' && job.role === 'fallback'),
      )
      throw new Unresolved('No checker verdict')
    }
    if (charge.evidence?.fault) {
      assert(note && settled.digest === note.priorTip && charge.evidence.fault === 'checker')
      assert(job.role === 'handoff' && e.checks.length === 0 && e.proof)
      assert(!note.confirmation.ok && note.confirmation.limit)
      assert.deepEqual(note.confirmation, note.repeat)
      e.checks = [note.confirmation]
    }
    let cursor = 0
    const verdict = await evaluate(job, e.proof, async () => e.checks[cursor++])
    assert.equal(cursor, e.checks.length)
    return { role: job.role, proof: e.proof, ...verdict, ms, tokens }
  }
  const reserve = (t: Task) => {
    capacity(
      caps.calls - count,
      caps.tokens - total,
      caps.seconds - (events[i - 1].time - start.time) / 1000,
      t,
    )
  }
  return { ask, reserve, position: () => i, total: () => total }
}
// The only adjustment admitted is a reproducible deterministic rejection
// on the last branch of the interrupted first block. No new model response.
export async function validateAmendment(
  tasks: Task[],
  events: Events,
  digest: string,
  note: Amendment,
) {
  assert.equal(note.original, digest)
  assert.equal(events.length, 11)
  assert.equal(events.at(-1)?.digest, note.priorTip)
  const start = events[0],
    last = events.at(-1)
  assert(
    start.kind === 'decision' &&
      start.run === 'start' &&
      last?.kind === 'settle' &&
      last.charges[0].evidence?.fault === 'checker',
  )
  assert.deepEqual(start.detail, preamble(tasks, digest))
  const reader = replay(events, digest, note)
  const rows = await play(tasks.slice(0, 3), reader.ask, reader.reserve)
  assert.equal(reader.position(), events.length)
  assert.equal(rows.at(-1)?.calls.at(-1)?.role, 'handoff')
  return rows
}

export async function run(
  tasks: Task[],
  ledger: BudgetLedger,
  digest: string,
  io: IO,
  note?: Amendment,
  unit?: { previous: string; branches: number; stages: number },
) {
  const prior = ledger.events(campaign)
  const history = note ? await validateAmendment(tasks, prior, digest, note) : []
  const recorded = history.flatMap((row) => row.calls)
  const seen = new Set(history.map((r) => r.target))
  if (unit) {
    assert(!note && tasks.length === 1 && prior.at(-1)?.digest === unit.previous)
    assert(
      !prior.some(
        (e) => e.kind === 'reserve' && e.request.context.target === tasks[0].statementHash,
      ),
      'Already attempted',
    )
  } else if (!note) assert.equal(ledger.events(campaign).length, 0, 'Campaign already started')
  tasks.forEach((task) => prompt({ task, role: 'probe' }))
  if (note) ledger.record(campaign, 'amendment', note)
  else ledger.record(campaign, 'start', { ...preamble(tasks, digest), ...(unit ? { unit } : {}) })
  const reserve = (t: Task, rows: Pair[]) => {
    if (seen.has(t.statementHash)) return
    io.before()
    const remaining = ledger.available(campaign, t.statementHash, caps, caps)
    capacity(remaining.calls, remaining.tokens, remaining.seconds, t)
    if (rows.length) io.notify?.(summary(rows))
  }
  const rows = await play(
    tasks,
    async (job) => {
      if (seen.has(job.task.statementHash)) {
        const entry = recorded.shift()
        assert(entry && entry.role === job.role)
        return entry
      }
      assert.equal(recorded.length, 0)
      io.before()
      const ticket = ledger.reserve({
        campaign,
        run: runKey(job),
        scope: digest,
        at: 0,
        width: 1,
        caps,
        runCaps: slot,
        perCallTokens: slot.tokens,
        minSeconds: slot.seconds,
        context: identify(job),
      })
      const timeout = (limit: number) => {
        const remaining = Math.min(limit, ticket.deadline - ledger.now() - 1000)
        assert(remaining > 0, 'No time for verification')
        return remaining
      }
      let tokens: number | null = null
      let success: Observation | undefined
      let stage = 'provider'
      const evidence: Evidence = { proof: null, checks: [], usage: {}, generateMs: 0 }
      try {
        const response = await io.generate(prompt(job), timeout(config.generateMs))
        evidence.generateMs = ledger.now() - ticket.start
        stage = 'meter'
        tokens = z.int().positive().parse(response.metadata.tokens)
        evidence.usage = response.metadata
        assert(tokens <= slot.tokens, 'Token overrun')
        try {
          evidence.proof = decodeProof(response.response).tactic
        } catch {
          /* Invalid text is never stored or checked. */
        }
        stage = 'checker'
        const verdict = await evaluate(job, evidence.proof, async (sub) => {
          const ms = timeout(config.checkMs)
          const before = ledger.now()
          const v = await io.check(job.task, sub, ms).catch((error) => {
            if (
              unit &&
              error instanceof Error &&
              error.message === 'Worker timed out' &&
              ms === config.checkMs &&
              ledger.now() - before >= ms &&
              evidence.checks.length === 0
            )
              stage = 'checker_deadline'
            throw error
          })
          evidence.checks.push(v)
          return v
        })
        success = {
          role: job.role,
          proof: evidence.proof,
          ...verdict,
          tokens,
          ms: ledger.now() - ticket.start,
        }
      } catch (e) {
        if (e instanceof InferenceFault) {
          tokens = e.meter?.tokens ?? null
          stage = e.category
        }
      }
      const settled = ledger.settle(ticket, [
        { tokens, evidence: { ...evidence, ...(!success ? { fault: stage } : {}) } },
      ])
      if (settled.reason || !success) throw Error('Campaign halted: ' + (settled.reason ?? stage))
      // Include any reservation/settlement overhead using ledger event times.
      const current = ledger.events(campaign).at(-1)!
      success.ms = current.time - ticket.start
      return success
    },
    reserve,
    unit,
  )
  const output = report(rows, note)
  const tip = ledger.record(campaign, 'end', output)
  return { ...output, tip }
}
export async function audit(tasks: Task[], ledger: BudgetLedger, digest: string) {
  const all = ledger.events(campaign)
  const changes = all.filter((x) => x.kind === 'decision' && x.run === 'amendment')
  assert(changes.length <= 1)
  const note = changes[0]?.kind === 'decision' ? (changes[0].detail as Amendment) : undefined
  if (note) {
    assert.equal(all.indexOf(changes[0]), 11)
    await validateAmendment(tasks, all.slice(0, 11), digest, note)
  }
  const events = all.filter((x) => x !== changes[0])
  const start = events[0],
    end = events.at(-1)
  assert(
    start?.kind === 'decision' &&
      start.run === 'start' &&
      end?.kind === 'decision' &&
      end.run === 'end',
    'Incomplete campaign',
  )
  assert.deepEqual(start.detail, preamble(tasks, digest))

  const reader = replay(events, digest, note)
  const rows = await play(tasks, reader.ask, reader.reserve)
  assert.equal(reader.position(), events.length - 1)
  assert(end.time - start.time <= caps.seconds * 1000)
  const output = report(rows, note)
  assert.deepEqual(end.detail, output)
  assert.equal(reader.total(), output.stats.physical.tokens)
  return { ...output, tip: end.digest, wallMs: end.time - start.time }
}
