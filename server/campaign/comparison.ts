// A one-family feasibility block. The shared opening belongs to every arm,
// but has one physical reservation. Only independent search buys width two.
import assert from 'node:assert/strict'
import { BudgetLedger } from '../forecast/ledger.ts'
import { sha } from '../../verifier/official/pins.ts'
import { hash } from './manifest.ts'
import { meter, formatSchema } from '../../benchmarks/minif2f/threads.ts'
import { type Plan, type Step, type IO, solo, render, writerPrompt } from './capability.ts'
import { type Assignment, prerequisite, pairSource, dependency, symbol } from './handoff.ts'
import { proposed, fromRejection, qualify, type Split, type Located } from './decomposition.ts'

export const key = 'comparison-01'
export const limits = { calls: 5, tokens: 325000, seconds: 7200 }
const physical = { calls: 13, tokens: 975000, seconds: 21600 }
export type TrialPlan = Plan & { controls: string }
type Arm = 'solo' | 'independent' | 'cooperative'
type Role = 'opening' | 'solo' | 'independent1' | 'independent2' | 'helper' | 'consumer'
type Stage = Arm | 'opening'
type Answer = Step['answer'] & { proposal?: string }
type Check = NonNullable<Step['check']>
type Checked = { code: string; check: Check }
export type ReviewInput = {
  checked: Checked[]
  winner?: string
  blank?: string
  upstream?: string
  without?: string
  id: string
}
type Review = {
  checks: Check[]
  blank?: Check
  upstream?: { source: string; worker: string; audit: string }
  term?: { source: string; worker: string; used: boolean }
  deletion?: Check
}
export type TrialIO = Pick<IO, 'check' | 'diagnose'> & {
  write: (role: Role, prompt: string, reset: boolean) => Promise<Answer>
  locate: (t: Plan['target'], proof: string, v: Check) => Promise<Located>
  review: (x: ReviewInput) => Promise<Review>
  original: (t: Plan['target'], proof: string, helper?: string, p?: Assignment) => string
}
export function order(digest: string): Arm[] {
  const arms: Arm[] = ['solo', 'independent', 'cooperative']
  const rank = (a: Arm) => sha('trial-v1|' + digest + '|' + a)
  return arms.sort((a, b) => (rank(a) < rank(b) ? -1 : 1))
}
type ArmResult = {
  arm: Arm
  calls: number
  tokens: number
  solved: boolean
  cooperation: boolean
  elapsedMs: number
  firstVerifiedMs: number | null
  reason: string
  winner?: string
}
type Fault = 'invalid_run' | 'usage_unknown' | 'overrun' | 'insufficient_reserve' | 'replay_failed'
type Status = Fault | 'opening_solved' | 'no_split' | 'complete'
class Halt extends Error {
  status: Fault
  constructor(status: Fault) {
    super(status)
    this.status = status
  }
}
type Task = Plan['target']
const opening = (t: Task) =>
  [
    'You are planning a rigorous Lean 4.33.1 proof. Work independently without tools. The file imports Mathlib, disables autoImplicit, and allows 4000000 heartbeats.',
    'Decompose the exact theorem into ONE useful, provable intermediate proposition and a short complete argument from it. Choose a substantive strictly simpler mathematical obstacle, never False, the target itself, a tautology, or a restatement. Aim for a reliable reduction. You may instead solve the original directly.',
    'Return JSON. In note put only the Lean proposition of your intermediate lemma, on a single line (max 1000 characters), using the existing binders. No name, assignment, proof, or explanation. In proof write only tactics completing the original assuming an additional LOCAL hypothesis psBridge of precisely that type after the existing binders. Use psBridge. Separate agents must later prove the proposed lemma from scratch. For a direct proof leave note empty and do not use psBridge.',
    'The theorem is already opened with := by. No leading by or initial indentation. Up to 500 lines and 32000 characters. No comments, commands, tabs, quotes, backslashes, @, #, sorry, placeholders, skip, native_decide, exact?, apply?, or self-reference.',
    ...(t.opens ?? []),
    'Original theorem: theorem candidate ' + t.statement + ' := by',
  ].join('\n')
function continuation(
  p: TrialPlan,
  split: Split,
  first: Answer,
  role: Role,
  task: Task,
  history: Step[],
  parent: Check | undefined,
) {
  return [
    'Common opening (untrusted proof data). Lean checked the reduction under one assumption only. No proof of the assumption is supplied by the planner.',
    JSON.stringify({
      original: p.target.statement,
      lemma: split.helperStatement,
      localName: split.name,
      opening: first.proof,
    }),
    ...(parent
      ? [
          'A separate writer proved this declaration, which passed twice in fresh workers. It is already in scope. Apply it by its exact global name with arguments in place of the local hypothesis in the common opening. Do not redeclare it.',
          'theorem ' + symbol + ' ' + split.helperStatement,
          'Source digest ' + parent.source,
        ]
      : role === 'helper'
        ? ['Prove only the intermediate theorem below. You may not assume it.']
        : [
            'Prove the entire original. You may prove the intermediate proposition as a local have and use the proposed continuation, or take your own route. No additional fact is in scope.',
          ]),
    writerPrompt({ ...p, target: task }, history, !history.length, 0),
  ].join('\n')
}
type Charge = { answer: Answer; start: number; end: number }
type Job = { role: Role; prompt: string; reset: boolean; parent?: string }
type Rows = ReturnType<BudgetLedger['events']>

// An audit drives the same decisions on an in-memory ledger with only the
// stored external observations and clock. No writer or verifier may run.
export async function auditTrial(db: BudgetLedger, original: TrialIO['original']) {
  const rows = db.events(key)
  const first = rows[0]
  assert(first?.kind === 'decision')
  const shadow: BudgetLedger = new BudgetLedger(
    ':memory:',
    () => rows[shadow.events(key).length]?.time ?? rows.at(-1)!.time,
  )
  try {
    const never = async (): Promise<never> => {
      throw Error('Unexpected IO during audit')
    }
    const r = await compare(
      shadow,
      first.detail.plan as TrialPlan,
      { write: never, check: never, diagnose: never, locate: never, review: never, original },
      rows,
    )
    assert.deepEqual(shadow.events(key), rows)
    return r
  } finally {
    shadow.close()
  }
}

export async function compare(db: BudgetLedger, p: TrialPlan, io: TrialIO, trace?: Rows) {
  assert.equal(db.events(key).length, 0, 'Allowance already bound')
  assert.deepEqual(p.caps, limits)
  assert(
    p.history && p.policy && p.controls && p.target.statementHash === sha(p.target.proposition),
  )
  const scope = hash(p),
    schema = hash(formatSchema('tactics'))
  const rows = () => db.events(key)
  let stage: Stage = 'opening'
  const record = (detail: Record<string, unknown>) => db.record(key, stage, detail)
  record({ plan: p, scope, order: order(p.target.statementHash) })
  const started = rows()[0].time
  const last = () => rows().at(-1)!.time
  const threads = new Map<string, string>(),
    turns = new Set<string>(),
    workers = new Set<string>()
  const distinct = (w: string) => {
    if (!w || workers.has(w)) throw new Halt('replay_failed')
    workers.add(w)
  }
  const arms: ArmResult[] = []
  let sharedMs = 0,
    sharedTokens = 0,
    calls = 0,
    known = 0,
    unknown = false,
    armStart = started,
    armCalls = 0,
    spent = 0
  let checked: Checked[] = []
  let chosen: Split | null = null
  let first: Answer
  async function observe<T>(kind: string, input: unknown, work: () => Promise<T>): Promise<T> {
    const event = trace?.[rows().length]
    if (trace) assert(event?.kind === 'decision' && event.detail.kind === kind)
    const from = event?.kind === 'decision' ? event.detail : undefined
    let data: T
    try {
      if (from?.fault) throw Error('archived fault')
      data = from ? (from.data as T) : await work()
    } catch {
      record({ kind, input: hash(input), fault: true })
      throw new Halt('invalid_run')
    }
    record({ kind, input: hash(input), data })
    return data
  }
  function guard() {
    if (
      last() - started > physical.seconds * 1000 ||
      last() - armStart + sharedMs > limits.seconds * 1000
    )
      throw new Halt('overrun')
  }
  async function check(code: string) {
    const v = await observe('check', code, () => io.check(code))
    distinct(v.worker)
    if (
      v.source !== sha(code) ||
      v.log === 'Declaration exceeded the bounded checker limit' ||
      (!v.ok && (!v.errors || !v.diagnostic))
    )
      throw new Halt('invalid_run')
    guard()
    return v
  }
  async function verify(code: string) {
    const v = await check(code)
    checked.push({ code, check: v })
    const replay = v.ok ? await check(code) : undefined
    if (v.ok && (!replay?.ok || replay.log !== v.log)) throw new Halt('replay_failed')
    return { check: v, replay }
  }
  async function wave(jobs: Job[], need: number) {
    const width = jobs.length,
      at = armCalls
    const runCaps =
      stage === 'opening'
        ? { ...limits, calls: 1 }
        : {
            calls: 4,
            tokens: limits.tokens - sharedTokens,
            seconds: limits.seconds - sharedMs / 1000,
          }
    if (
      spent + width * 65000 > runCaps.tokens ||
      at + width > runCaps.calls ||
      db.now() - armStart + need * 1000 > runCaps.seconds * 1000 ||
      db.now() - started + need * 1000 > physical.seconds * 1000
    )
      throw new Halt('insufficient_reserve')
    const ticket = db.reserve({
      campaign: key,
      run: stage,
      scope,
      at,
      caps: physical,
      runCaps,
      width,
      perCallTokens: 65000,
      minSeconds: need,
      context: {
        schema,
        jobs: jobs.map(({ prompt, ...rest }) => ({ ...rest, prompt: sha(prompt) })),
      },
    })
    const archived = trace?.[rows().length]
    let evidence: Charge[]
    if (trace) {
      assert(archived?.kind === 'settle')
      evidence = archived.charges.map((c) => c.evidence as Charge)
    } else
      evidence = await Promise.all(
        jobs.map(async (j) => {
          const start = db.now()
          let answer: Answer
          try {
            answer = await io.write(j.role, j.prompt, j.reset)
          } catch {
            answer = { fault: 'writer' }
          }
          if (!meter.safeParse(answer.usage).success) answer = { fault: 'meter' }
          return { start, end: db.now(), answer }
        }),
      )
    const paid = db.settle(
      ticket,
      evidence.map((e) => ({ tokens: e.answer.usage?.totalTokens ?? null, evidence: e })),
    )
    calls += width
    armCalls += width
    for (const e of evidence) {
      if (!e.answer.usage) unknown = true
      else {
        meter.parse(e.answer.usage)
        spent += e.answer.usage.totalTokens
        known += e.answer.usage.totalTokens
      }
    }
    if (unknown) throw new Halt('usage_unknown')
    if (paid.reason) throw new Halt('overrun')
    for (const [i, { answer: a, start, end }] of evidence.entries()) {
      const j = jobs[i],
        name = j.role === 'opening' ? 'solo' : j.role
      if (
        !solo.eligible([], a) ||
        a.issue ||
        turns.has(a.turn!) ||
        start < ticket.start ||
        end < start ||
        end > last() ||
        (j.reset
          ? [...threads.values()].includes(a.thread!) || threads.has(name)
          : threads.get(name) !== a.thread)
      )
        throw new Halt('invalid_run')
      threads.set(name, a.thread!)
      turns.add(a.turn!)
    }
    return evidence.map((e) => e.answer)
  }
  async function review(winner?: { proof: string; helper?: string; p?: Assignment }) {
    const input: ReviewInput = { id: p.target.id, checked }
    if (winner) {
      const { proof, helper, p: assignment } = winner
      const full = (a: string) =>
        assignment ? pairSource(assignment, helper, a) : render(p.target, a)
      input.winner = full(proof)
      assert(checked.some((x) => x.code === input.winner && x.check.ok))
      input.blank = full('skip')
      input.upstream = io.original(p.target, proof, helper, assignment)
      if (helper) input.without = render(p.target, proof)
    }
    const r = await observe('review', input, () => io.review(input))
    guard()
    if (r.checks.length !== checked.length) throw new Halt('replay_failed')
    for (const [i, v] of r.checks.entries()) {
      distinct(v.worker)
      const old = checked[i].check
      if (v.source !== old.source || v.log !== old.log || v.ok !== old.ok)
        throw new Halt('replay_failed')
    }
    if (!winner) return false
    if (
      !r.blank ||
      r.blank.ok ||
      !r.blank.log.includes('unsolved goals') ||
      r.blank.source !== sha(input.blank!) ||
      !r.upstream?.audit ||
      r.upstream.source !== sha(input.upstream!)
    )
      throw new Halt('replay_failed')
    distinct(r.blank.worker)
    distinct(r.upstream.worker)
    if (!input.without) return false
    if (
      !r.term ||
      r.term.source !== sha(input.winner!) ||
      !r.deletion ||
      r.deletion.source !== sha(input.without)
    )
      throw new Halt('replay_failed')
    distinct(r.term.worker)
    distinct(r.deletion.worker)
    return dependency(winner.proof, r.deletion, r.term.used)
  }
  async function runArm(arm: Arm, split: Split) {
    stage = arm
    spent = armCalls = 0
    checked = []
    record({ begin: arm, split: hash(split), sharedTokens, sharedMs })
    armStart = last()
    const assignment: Assignment = {
      ...p,
      fact: split.fact,
      helperStatement: split.helperStatement,
    }
    const histories = new Map<Role, Step[]>()
    let parent: Step | undefined
    let winner: { proof: string; helper?: string; p?: Assignment } | undefined
    let firstVerifiedMs: number | null = null
    let reason = 'budget_spent'
    while (armCalls < 4 && !winner) {
      const roles: Role[] =
        arm === 'solo'
          ? ['solo']
          : arm === 'independent'
            ? ['independent1', 'independent2']
            : [parent ? 'consumer' : 'helper']
      const task = roles[0] === 'helper' ? prerequisite(assignment) : p.target
      const jobs = roles.map((role) => {
        const prior = histories.get(role) ?? []
        return {
          role,
          prompt: continuation(p, split, first, role, task, prior, parent?.check),
          reset: role !== 'solo' && !prior.length,
          ...(parent ? { parent: parent.check!.source } : {}),
        }
      })
      const need = roles[0] === 'helper' ? 4600 : roles.length === 2 ? 3250 : 3000
      if (!parent && arm === 'cooperative' && sharedTokens + spent + 130000 > limits.tokens)
        throw new Halt('insufficient_reserve')
      const answers = await wave(jobs, need)
      for (const [i, a] of answers.entries()) {
        const role = roles[i],
          prior = histories.get(role) ?? []
        if (!solo.eligible(prior, a)) throw new Halt('invalid_run')
        const proof = a.proof!
        const code = parent
          ? pairSource(assignment, parent.answer.proof!, proof)
          : render(task, proof)
        const s: Step = { answer: a, ...(await verify(code)) }
        prior.push(s)
        histories.set(role, prior)
        if (s.check!.ok) {
          if (role === 'helper') parent = s
          else if (!winner) {
            firstVerifiedMs = sharedMs + last() - armStart
            winner = parent ? { proof, helper: parent.answer.proof!, p: assignment } : { proof }
          }
        }
      }
      if (winner) {
        reason = 'verified'
        break
      }
      if (arm === 'cooperative' && !parent && armCalls === 2) {
        reason = 'helper_rejected'
        break
      }
      if (armCalls === 4 || (roles[0] === 'helper' && parent)) continue
      for (const role of roles) {
        const s = histories.get(role)!.at(-1)!
        const probe = parent
          ? { ...task, statement: '(' + symbol + ' : ' + split.fact + ') ' + task.statement }
          : task
        const args = [probe, s.answer.proof!, s.answer.queries ?? [], s.check!] as const
        s.feedback = await observe('diagnose', args, () => io.diagnose(...args))
        guard()
      }
    }
    const cooperation = await review(winner)
    const result = {
      arm,
      calls: 1 + armCalls,
      tokens: sharedTokens + spent,
      elapsedMs: sharedMs + last() - armStart,
      firstVerifiedMs,
      reason,
      solved: !!winner,
      cooperation,
      ...(winner
        ? {
            winner: sha(
              winner.p
                ? pairSource(winner.p, winner.helper, winner.proof)
                : render(p.target, winner.proof),
            ),
          }
        : {}),
    }
    arms.push(result)
    record({ result })
  }
  async function run(): Promise<Status> {
    first = (await wave([{ role: 'opening', prompt: opening(p.target), reset: true }], 3000))[0]
    if (first.proposal) chosen = proposed(p.target, first.proof!, first.proposal)
    else {
      const { check: v } = await verify(render(p.target, first.proof!))
      if (v.ok) {
        await review({ proof: first.proof! })
        return 'opening_solved'
      }
      const located = await observe('locate', v, () => io.locate(p.target, first.proof!, v))
      distinct(located.worker)
      chosen = fromRejection(p.target, first.proof!, located)
    }
    if (!chosen) {
      if (checked.length) await review()
      return 'no_split'
    }
    const validation = await qualify(chosen, check)
    record({ split: chosen, validation })
    if (!validation.qualified) {
      if (checked.length) await review()
      return 'no_split'
    }
    if (checked.length) await review()
    sharedMs = last() - started
    sharedTokens = spent
    for (const arm of order(p.target.statementHash)) await runArm(arm, chosen)
    return 'complete'
  }
  let status: Status
  try {
    status = await run()
  } catch (e) {
    if (!(e instanceof Halt)) throw e
    status = e.status
  }
  const outcome = { status, calls, known, tokens: unknown ? null : known, arms }
  record({ outcome })
  return { ...outcome, elapsedMs: last() - started, ledger: rows().at(-1)!.digest }
}

// Count the opener once physically, once per strategy in the comparison.
// Preserve actual paid calls (including the other member of a winning wave).
export function progress(db: BudgetLedger) {
  const events = db.events(key)
  if (!events.length) return { key, status: 'unbound', calls: 0 }
  const root = events[0]
  assert(root.kind === 'decision')
  const plan = root.detail.plan as TrialPlan
  const end = events.at(-1)!
  const outcome =
    end.kind === 'decision'
      ? (end.detail.outcome as Awaited<ReturnType<typeof compare>> | undefined)
      : undefined
  function tally(arm?: Arm | 'opening') {
    let calls = 0,
      known = 0,
      input = 0,
      cached = 0,
      output = 0,
      reasoning = 0,
      unknown = 0,
      settled = 0,
      writerMs = 0,
      overlapMs = 0,
      reviewMs = 0
    for (const [i, e] of events.entries()) {
      const run = e.kind === 'reserve' ? e.request.run : e.run
      if (arm && run !== arm && run !== 'opening') continue
      if (e.kind === 'reserve') calls += e.request.width
      if (e.kind === 'decision' && e.detail.kind) reviewMs += e.time - events[i - 1].time
      if (e.kind !== 'settle') continue
      const charges = e.charges.map((x) => x.evidence as Charge)
      if (charges.length === 2)
        overlapMs += Math.max(
          0,
          Math.min(...charges.map((x) => x.end)) - Math.max(...charges.map((x) => x.start)),
        )
      for (const c of charges) {
        settled++
        writerMs += c.end - c.start
        const u = c.answer.usage
        if (!u) {
          unknown++
          continue
        }
        known += u.totalTokens
        input += u.inputTokens
        cached += u.cachedInputTokens
        output += u.outputTokens
        reasoning += u.reasoningOutputTokens
      }
    }
    const valid = unknown === 0 && settled === calls
    return {
      calls,
      settled,
      unknown,
      known,
      tokens: valid ? known : null,
      input: valid ? input : null,
      cached: valid ? cached : null,
      output: valid ? output : null,
      reasoning: valid ? reasoning : null,
      writerMs,
      overlapMs,
      reviewMs,
    }
  }
  const arms = order(plan.target.statementHash).map((arm) => {
    const item = events.find((e) => e.kind === 'decision' && e.run === arm && e.detail.result)
    const state = item?.kind === 'decision' ? (item.detail.result as ArmResult) : undefined
    const active = events.some((e) => e.kind === 'decision' && e.run === arm)
    return {
      arm,
      ...(active ? tally(arm) : {}),
      ...(state ?? { reason: active ? 'incomplete' : 'not_started' }),
    }
  })
  const cutoff =
    outcome?.status === 'complete' ? Math.min(...outcome.arms.map((a) => a.calls)) : null
  const matched =
    cutoff === null
      ? null
      : {
          calls: cutoff,
          solved: Object.fromEntries(
            outcome!.arms.map((a) => [a.arm, a.solved && a.calls <= cutoff]),
          ),
        }
  return {
    key,
    matched,
    status: outcome?.status ?? 'running',
    target: plan.target.id,
    manifest: hash(plan),
    ledger: end.digest,
    elapsedMs: (outcome ? end.time : db.now()) - root.time,
    ...tally(),
    opening: tally('opening'),
    arms,
  }
}
