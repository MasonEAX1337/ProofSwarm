import assert from 'node:assert/strict'
import { z } from 'zod'
import { formatSchema } from '../../benchmarks/minif2f/threads.ts'
import { transfer } from '../../benchmarks/campaign/gates.ts'
import { sha } from '../../verifier/official/pins.ts'
import { guideAttempt } from '../attempt.ts'
import { type BudgetLedger } from '../forecast/ledger.ts'
import { deletionEvidence, symbolFor, type Lemma } from '../lemmas.ts'
import { hash, reserve } from './manifest.ts'
import type { Task, IO, Job, Check, Verdict, Reply } from './controller.ts'
import type { Packet } from './transfer-input.ts'

export const key = 'transfer-01'
export const limits = { calls: 2, seconds: 1200, tokens: 40000 }
export function consent(request: unknown, p: Packet) {
  return z
    .object({
      key: z.literal(key),
      digest: z.literal(hash(p)),
      live: z.literal(true),
      acceptReportedMetering: z.literal(true),
    })
    .strict()
    .parse(request)
}

type Probe = { ok: boolean; receipt: unknown }
export type Bridge = {
  preflight: (packet: Packet, ms: number) => Promise<Probe>
  write: IO['write']
  verify: (job: Job, helpers: Check[], ms: number, packet: Packet) => Promise<Verdict>
}
type Answer = Reply & { slot: number; started: number; ended: number; promptHash: string }
type Step = 'helper' | 'consumer' | 'replay' | 'delete'
type Status =
  | 'blocked_preflight'
  | 'insufficient_reserve'
  | 'outside_budget'
  | 'usage_unknown'
  | 'invalid_run'
  | 'helper_rejected'
  | 'original_rejected'
  | 'replay_disagreed'
  | 'transfer_verified'
  | 'no_dependency'
  | 'inconclusive'
type State = {
  packet: Packet
  started: number
  probe?: Probe
  answers: Answer[]
  checks: Check[]
  tokens: number | null
  calls: number
  pending: boolean
}
type Action = { write: 1 | 2; need: number } | { verify: Step; need: number } | { stop: Status }

function task(p: Packet, slot: 1 | 2): Task {
  const helper = slot === 1
  const statement = helper ? p.helper : p.qualified
  const facts = helper ? [] : [{ name: symbolFor(p.helper), statement: p.helper }]
  const prompt = guideAttempt(
    [
      'You are an independent Lean 4.33.1 proof writer. Return JSON with proof and note. No tools, source search, placeholders, declaration commands, or invocation of the target or its variants. The proof is checked outside the imported namespace.',
      'Only the stated definitions and ordinary library facts are available. Use fully qualified identifiers. Do not guess names of specialized theorems. Establish any additional facts you need.',
      ...(p.format
        ? [
            'Put only the tactics after := by in proof. Omit the leading by and initial indentation. Keep indentation inside nested blocks.',
          ]
        : []),
      helper
        ? 'Prove the assigned prerequisite. No other writer will repair it.'
        : 'Prove the entire original statement. The listed local fact was independently verified and is in scope under its exact name. Use it directly when applicable.',
      JSON.stringify({
        import: p.target.module,
        definitions: p.context,
        goal: statement,
        availableLocalFacts: facts,
      }),
    ].join('\n'),
    statement,
  )
  return {
    ...(p.format ? { format: p.format } : {}),
    agent: 'writer-' + slot,
    slot,
    wave: slot,
    key: helper ? 'h1' : 'goal',
    role: helper ? 'helper' : 'consumer',
    statement,
    dependencies: helper ? [] : ['h1'],
    parents: helper ? [] : [1],
    prompt,
  }
}
function jobFor(s: State, role: Step): Job {
  const helper = role === 'helper',
    slot = helper ? 1 : 2
  return {
    slot,
    role,
    key: helper ? 'h1' : 'goal',
    statement: helper ? s.packet.helper : s.packet.qualified,
    dependencies: helper || role === 'delete' ? [] : ['h1'],
    proof: s.answers[slot - 1].proof!,
  }
}
const available = (s: State, at: number) => (s.started + limits.seconds * 1000 - at) / 1000

// One prerequisite and one consumer. Every admission includes all downstream
// verification, the deletion control and thirty seconds for cleanup.
function decide(s: State, at: number): Action {
  const stop = (code: Status) => ({ stop: code })
  if (available(s, at) < 0 || (s.tokens !== null && s.tokens > limits.tokens))
    return stop('outside_budget')
  if (s.pending || s.tokens === null) return stop('usage_unknown')
  if (!s.probe?.ok) return stop('blocked_preflight')
  const [writer, consumer] = s.answers
  const [helper, original, replay, deleted] = s.checks
  if (
    s.answers.some(
      (a) =>
        a.error ||
        !a.proof ||
        !a.tokens ||
        !a.thread ||
        !a.turn ||
        a.observedModel !== s.packet.environment.model ||
        a.observedEffort !== 'medium',
    )
  )
    return stop('invalid_run')
  if (consumer && (consumer.thread === writer.thread || consumer.turn === writer.turn))
    return stop('invalid_run')
  let action: Exclude<Action, { stop: Status }>
  if (!writer) action = { write: 1, need: 930 }
  else if (!helper) action = { verify: 'helper', need: 810 }
  else if (!helper.ok) return stop('helper_rejected')
  else if (!consumer) action = { write: 2, need: 690 }
  else if (!original) action = { verify: 'consumer', need: 570 }
  else if (!original.ok) return stop('original_rejected')
  else if (!replay) action = { verify: 'replay', need: 390 }
  else if (!replay.ok || original.code !== replay.code || original.worker === replay.worker)
    return stop('replay_disagreed')
  else if (!deleted) action = { verify: 'delete', need: 210 }
  else {
    const lemma = helper.receipt as Lemma
    const referenced = consumer.proof!.split(/[^\p{L}\p{N}_']/u).includes(lemma.symbol)
    if (deleted.ok || !referenced) return stop('no_dependency')
    const evidence = deletionEvidence([lemma], lemma.id, deleted.code, deleted)
    const credit = transfer({
      solved: 1,
      author: writer.slot,
      consumer: consumer.slot,
      seen: helper.ended <= consumer.started,
      referenced,
      required: evidence.required && deleted.code !== original.code,
    })
    return stop(credit ? 'transfer_verified' : 'inconclusive')
  }
  if (
    available(s, at) < action.need ||
    ('write' in action && limits.tokens - s.tokens < (3 - action.write) * reserve)
  )
    return stop('insufficient_reserve')
  return action
}
function binding(s: State, slot: 1 | 2) {
  const { prompt, ...data } = task(s.packet, slot)
  return {
    ...data,
    ...(data.format ? { schemaHash: hash(formatSchema(data.format)) } : {}),
    idempotency: key + '/' + slot,
    promptHash: sha(prompt),
    parent: slot === 2 ? s.checks[0].sourceHash : null,
  }
}
function initial(packet: Packet, started: number): State {
  return { packet, started, calls: 0, tokens: 0, pending: false, answers: [], checks: [] }
}

// Reconstruct each admission from its chronological prefix and compare the
// exact prompt digest, source, parent, receipt and charge before assigning credit.
export function inspectTransfer(db: BudgetLedger) {
  const rows = db.events(key)
  const first = rows[0]
  assert(first?.kind === 'decision' && first.detail.packet, 'No bound transfer experiment')
  const p = first.detail.packet as Packet
  assert.equal(first.detail.digest, hash(p))
  assert(p.format === undefined || p.format === 'tactics')
  assert.deepEqual(first.detail.limits, limits)
  const s = initial(p, first.time)
  let ticket = '',
    last = first.time
  let status: Status | 'running' = 'running'
  for (const row of rows.slice(1)) {
    assert(row.time >= last && status === 'running')
    if (row.kind === 'reserve') {
      const q = row.request
      const action = decide(s, row.time)
      assert('write' in action)
      assert.deepEqual(q.context, binding(s, action.write))
      assert.deepEqual(q.caps, limits)
      assert.deepEqual(q.runCaps, limits)
      assert(
        q.scope === hash(p) &&
          q.at === s.calls &&
          q.width === 1 &&
          q.campaign === key &&
          q.run === key &&
          q.perCallTokens === reserve &&
          q.minSeconds === action.need,
      )
      s.calls++
      s.pending = true
      ticket = row.digest
    } else if (row.kind === 'settle') {
      assert(s.pending && row.ticket === ticket && row.charges.length === 1)
      const charge = row.charges[0],
        answer = charge.evidence?.answer as Answer
      assert(
        answer.slot === s.calls &&
          answer.started >= last &&
          answer.ended >= answer.started &&
          answer.ended <= row.time,
      )
      assert.equal(answer.promptHash, binding(s, answer.slot === 1 ? 1 : 2).promptHash)
      assert.equal(charge.tokens, answer.tokens)
      s.answers.push(answer)
      s.tokens = charge.tokens === null ? null : s.tokens! + charge.tokens
      s.pending = false
    } else {
      const d = row.detail
      if (d.probe) {
        assert(!s.probe && !s.calls)
        s.probe = d.probe as Probe
      } else if (d.check) {
        const c = d.check as Check
        const action = decide(s, c.started)
        assert(
          'verify' in action && c.started >= last && c.ended >= c.started && c.ended <= row.time,
        )
        const expected = jobFor(s, action.verify)
        for (const k of Object.keys(expected) as (keyof Job)[]) assert.deepEqual(c[k], expected[k])
        assert(
          c.worker && !s.checks.some((x) => x.worker === c.worker) && c.sourceHash === sha(c.code),
        )
        if (c.role === 'helper' && c.ok)
          assert.equal((c.receipt as Lemma).symbol, symbolFor(p.helper))
        s.checks.push(c)
      } else if (d.status) {
        const decision = decide(s, row.time)
        if (d.phase === undefined) assert('stop' in decision && decision.stop === d.status)
        else assert(d.status === 'invalid_run')
        status = d.status as Status
      } else throw Error('Unexpected transfer event')
    }
    last = row.time
  }
  if (s.pending) s.tokens = null
  const credit = status === 'transfer_verified'
  return {
    ...s,
    status,
    credit,
    verified: credit || status === 'no_dependency' || status === 'inconclusive',
    digest: rows.at(-1)!.digest,
    ended: status === 'running' ? null : last,
  }
}

export async function runTransfer(db: BudgetLedger, p: Packet, io: Bridge) {
  if (db.events(key).length) throw Error('The one-time transfer allowance is already bound')
  const record = (event: Record<string, unknown>) => db.record(key, key, event)
  record({ packet: p, digest: hash(p), limits })
  const begin = db.events(key)[0].time
  let phase = 'preflight'
  try {
    const probe = await io.preflight(p, 270000)
    record({ probe })
    for (;;) {
      const s = inspectTransfer(db)
      const started = db.now()
      const action = decide(s, started)
      if ('stop' in action) {
        record({ status: action.stop })
        break
      }
      if ('write' in action) {
        phase = 'writer-' + action.write
        const t = task(p, action.write)
        const ticket = db.reserve({
          campaign: key,
          run: key,
          scope: hash(p),
          at: s.calls,
          caps: limits,
          runCaps: limits,
          width: 1,
          perCallTokens: reserve,
          minSeconds: action.need,
          context: binding(s, action.write),
        })
        const start = db.now()
        let a: Reply
        try {
          a = await io.write(t, Math.min(120000, ticket.deadline - start - 30000), p.target)
        } catch {
          a = { tokens: null, error: 'provider' }
        }
        const answer = {
          ...a,
          slot: t.slot,
          promptHash: sha(t.prompt),
          started: start,
          ended: db.now(),
        }
        db.settle(ticket, [{ tokens: a.tokens, evidence: { answer } }])
      } else {
        phase = action.verify
        const job = jobFor(s, action.verify)
        const timeout = Math.min(
          job.key === 'goal' ? 180000 : 120000,
          begin + limits.seconds * 1000 - started - 30000,
        )
        const v = await io.verify(job, job.dependencies.length ? [s.checks[0]] : [], timeout, p)
        record({ check: { ...job, ...v, sourceHash: sha(v.code), started, ended: db.now() } })
      }
    }
  } catch {
    record({ status: 'invalid_run', phase })
  }
  return inspectTransfer(db)
}
