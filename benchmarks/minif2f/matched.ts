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
const report = (rows: Pair[]) => ({
  stats: summary(rows),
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
export async function run(tasks: Task[], ledger: BudgetLedger, digest: string, io: IO) {
  assert.equal(ledger.events(campaign).length, 0, 'Campaign already started')
  tasks.forEach((task) => prompt({ task, role: 'probe' }))
  ledger.record(campaign, 'start', preamble(tasks, digest))
  const reserve = (t: Task, rows: Pair[]) => {
    io.before()
    const remaining = ledger.available(campaign, t.statementHash, caps, caps)
    capacity(remaining.calls, remaining.tokens, remaining.seconds, t)
    if (rows.length) io.notify?.(summary(rows))
  }
  const rows = await play(
    tasks,
    async (job) => {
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
          const v = await io.check(job.task, sub, timeout(config.checkMs))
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
  )
  const output = report(rows)
  const tip = ledger.record(campaign, 'end', output)
  return { ...output, tip }
}
export async function audit(tasks: Task[], ledger: BudgetLedger, digest: string) {
  const events = ledger.events(campaign)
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
  let i = 1,
    total = 0,
    count = 0
  const rows = await play(
    tasks,
    async (job) => {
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
        e = charge.evidence as Evidence
      const tokens = z.int().positive().parse(charge.tokens)
      assert.equal(z.object({ tokens: z.int().positive() }).parse(e.usage).tokens, tokens)
      const ms = settled.time - held.time
      assert(
        ms >= e.generateMs &&
          e.generateMs >= 0 &&
          ms <= slot.seconds * 1000 &&
          tokens <= slot.tokens,
      )
      assert(++count <= caps.calls && total + slot.tokens <= caps.tokens)
      total += tokens
      let cursor = 0
      const verdict = await evaluate(job, e.proof, async () => e.checks[cursor++])
      assert.equal(cursor, e.checks.length)
      return { role: job.role, proof: e.proof, ...verdict, ms, tokens }
    },
    (t) => {
      capacity(
        caps.calls - count,
        caps.tokens - total,
        caps.seconds - (events[i - 1].time - start.time) / 1000,
        t,
      )
    },
  )
  assert.equal(i, events.length - 1)
  assert(end.time - start.time <= caps.seconds * 1000)
  const output = report(rows)
  assert.deepEqual(end.detail, output)
  assert.equal(total, output.stats.physical.tokens)
  return { ...output, tip: end.digest, wallMs: end.time - start.time }
}
