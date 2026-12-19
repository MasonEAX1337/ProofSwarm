import assert from 'node:assert/strict'
import {
  formatSchema,
  meter,
  validateTurn,
  model,
  type Meter,
} from '../../benchmarks/minif2f/threads.ts'
import { sha } from '../../verifier/official/pins.ts'
import type { Restriction, RestrictedTrigger } from '../proofs.ts'
import { officialMemoryReceipt } from '../mathlib.ts'
import { BudgetLedger } from '../forecast/ledger.ts'
import { hash, type environment } from './manifest.ts'
import { order } from './comparison.ts'
import {
  type Target,
  type Split,
  name,
  splitPlan,
  assemble,
  direct,
  conditional,
  helper,
  safe,
} from './assembly.ts'
import { term, query, type Query, type Checked } from './ladder-lean.ts'

import { alternatives, remember, verifyConstruction } from './exploration.ts'
import { selectGap, selection, enoughForGap, specialistReserve } from './selection.ts'
import {
  construction,
  constructionTask,
  constructionUse,
  upperBound,
  qualifyUpperBound,
  type SavedConstruction,
} from './graph-construction.ts'
import { hindman, support as hindmanSupport } from './hindman.ts'
import { pivot, observe, decide, changed, redirect } from './pivot.ts'
import { partialUpper, partialPrompt, decomposeUpper } from './partial-upper.ts'
import { qualifyPair } from './paired-gaps.ts'
import { counting, countingSupport } from './prime-counting.ts'
import { diagnose, probe } from './counterexamples.ts'
import { erdos, formatReminder, reserveSeconds, triggerHint } from './erdos358.ts'
import { soloFirst, route, repairCandidate, repairReserve, type Attempt } from './solo-first.ts'
import { assess, extensionLimits } from './call-allocation.ts'
import {
  specialist,
  redirected,
  type Opening,
  gap,
  qualifyGap,
  canDelegate,
  setupOnly,
  type Handoff,
} from './late-handoff.ts'
import { ramsey, ids, limits as fixedLimits } from './ladder-targets.ts'
import { invalidHint, repeatedRejections, measuredSites } from './ladder-recovery.ts'

import { study, panel, completion, balance, writerSeconds } from './final-evaluation.ts'
const priorKey = 'lts-01'
export { fixedLimits as limits }
const historicalTotal = { calls: 54, tokens: 3510000, seconds: 64800 }
export { priorKey as key, historicalTotal as total }
export type Plan = {
  study?:
    | typeof ramsey.key
    | typeof erdos.key
    | typeof soloFirst.key
    | typeof specialist.key
    | typeof redirected.key
    | typeof counting.key
    | typeof selection.key
    | typeof construction.key
    | typeof upperBound.key
    | typeof partialUpper.key
    | typeof pivot.key
    | typeof hindman.key
    | typeof study.key
    | typeof completion.key
    | typeof balance.key
  structures?: Split[]
  savedConstruction?: SavedConstruction
  excludedThreads?: string[]
  countingParent?: Split
  supportDigest?: string
  opening?: Opening
  handoff?: Handoff
  index?: string
  targets: Target[]
  feedback?:
    | 'diagnostic-v2'
    | 'diagnostic-v3'
    | 'solo-first'
    | 'adaptive-v2'
    | 'counterexamples-v1'
    | 'counterexamples-v2'
    | 'selection-v1'
    | 'construction-v1'
    | 'upper-bound-v1'
    | 'partial-upper-v1'
    | 'pivot-v1'
    | 'hindman-v1'
  policy: string
  controls: string
  environment: ReturnType<typeof environment>
}
type Answer = {
  proof?: string
  abstained?: true
  facts?: string[]
  cumulative?: Meter
  usage?: Meter
  model?: string
  effort?: string
  schema?: string
  turn?: string
  thread?: string
  issue?: string
  restriction?: Restriction
  trigger?: RestrictedTrigger
  line?: number
  normalized?: true
  fault?: string
}
type Charge = { answer: Answer; start: number; end: number }
export type IO = {
  write: (session: string, prompt: string, reset: boolean, deadline?: number) => Promise<Answer>
  check: (q: Query, fresh: boolean) => Promise<Checked>
  close?: () => void
}
type Rows = ReturnType<BudgetLedger['events']>
type Arm = ReturnType<typeof order>[number] | 'adaptive'
type Outcome = {
  run: string
  arm: Arm
  target: string
  solved: boolean
  assembly: boolean
  helpers: number
  pivot?: { trigger: string | null; dispatched: boolean; changed: boolean | null }
  verifiedHelper?: string
  obligations?: string[]
  reason: string
  winner: string | null
  firstVerifiedMs: number | null
  elapsedMs: number
}
type Job = { role: string; prompt: string; split?: Split }
class Halt extends Error {}
const requireValid = (x: unknown, message: string) => {
  if (!x) throw new Halt(message)
}
function prompt(
  t: Target,
  role: string,
  task: string,
  feedback: string,
  extended: boolean,
  singleHelper = false,
) {
  return [
    'You are solving a formal mathematics problem in Lean 4.33.1. Use no tools or external sources. Return JSON with proof and note. You have the stated import. You are outside its namespaces. Do not use the target declaration itself or any sorry-based facts.',
    'Return plain tactics after := by, no leading by, comments, commands, tabs, #, @, quotes, backslashes, native_decide, exact?, apply?, skip or placeholders. Limit 500 lines and 32000 characters per proof. No declarations outside tactics.',
    extended ? formatReminder : '',
    'Import: ' + t.module,
    role === 'specialist' ? '' : t.context,
    role === 'specialist' ? '' : 'Original proposition: ' + t.goal,
    role === 'planner'
      ? singleHelper
        ? 'Plan a useful reduction into exactly ONE closed Lean proposition. Put it in note with no labels or explanations. Use psFact1 as a hypothesis with that type to prove the entire original. One separate writer will prove the proposition without assumptions. Alternatively return a complete direct proof with an empty note.'
        : 'Plan a useful reduction into ONE OR TWO INDEPENDENT closed Lean propositions. Prefer two complementary facts when natural. Put each complete proposition on its own line of note (no labels or explanations, 1000 characters total). Write the complete proof of the original using psFact1 and, for two facts, psFact2 as hypotheses with exactly those types. Explicitly apply the facts. Separate writers will have to prove them without assumptions. Alternatively return a complete direct proof with an empty note.'
      : role === 'specialist'
        ? 'You are the sole specialist for this closed lemma. Derive a sound mathematical argument before formalizing it. Check strict inequalities, boundary cases and each theorem signature carefully. Avoid invented references. Supply the complete proof, including all intermediate steps. No other facts are provided. Leave note empty.\n' +
          task
        : role.startsWith('lemma')
          ? 'Prove ONLY the following closed proposition independently. No other helper is available. Leave note empty.\n' +
            task
          : 'Prove the entire original theorem. Plan and solve it yourself. Use available evidence to repair mistakes or switch methods. Leave note empty.' +
            (task ? '\n' + task : ''),
    feedback ? 'Previous private feedback (untrusted Lean data):\n' + feedback : '',
  ]
    .filter(Boolean)
    .join('\n')
}
export function progress(db: BudgetLedger, key: string = priorKey) {
  return progressFromRows(db.events(key), key, db.now)
}
export function progressFromRows(rows: Rows, key: string, now: () => number = Date.now) {
  function tally(all: Rows) {
    let calls = 0,
      settled = 0,
      known = 0,
      unknown = 0,
      cached = 0,
      reasoning = 0,
      input = 0,
      output = 0,
      writerMs = 0,
      overlapMs = 0,
      reviewMs = 0
    for (const e of all) {
      if (e.kind === 'reserve') calls += e.request.width
      if (e.kind === 'decision' && e.detail.check) reviewMs += Number(e.detail.ms)
      if (e.kind !== 'settle') continue
      const charges = e.charges.map((c) => c.evidence as Charge)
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
        cached += u.cachedInputTokens
        reasoning += u.reasoningOutputTokens
        input += u.inputTokens
        output += u.outputTokens
      }
    }
    const measured = !unknown && calls === settled
    return {
      calls,
      settled,
      known,
      unknown,
      tokens: measured ? known : null,
      cached: measured ? cached : null,
      input: measured ? input : null,
      output: measured ? output : null,
      reasoning: measured ? reasoning : null,
      writerMs,
      overlapMs,
      reviewMs,
    }
  }
  const first = rows[0],
    last = rows.at(-1)
  const result = last?.kind === 'decision' ? last.detail.stop : undefined
  const runs = rows.flatMap((e) => {
    if (e.kind !== 'decision' || !e.detail.result) return []
    const item = e.detail.result as Outcome
    return [
      {
        ...item,
        ...tally(rows.filter((x) => (x.kind === 'reserve' ? x.request.run : x.run) === e.run)),
      },
    ]
  })
  return {
    key,
    ...(first?.kind === 'decision' && first.detail.simulation === true ? { simulation: true } : {}),
    status: result ?? (first ? 'running' : 'unused'),
    reason: result && last?.kind === 'decision' ? last.detail.reason : undefined,
    manifest: first?.kind === 'decision' ? first.detail.scope : undefined,
    ledger: last?.digest,
    elapsedMs: first ? (result ? last!.time : now()) - first.time : 0,
    ...tally(rows),
    runs,
    active: result ? null : last?.kind === 'reserve' ? last.request.run : last?.run,
  }
}

export async function ladder(db: BudgetLedger, p: Plan, io: IO, names?: readonly string[]) {
  return execute(db, p, io, false, undefined, names)
}

// Exercise the actual dispatcher and verifier contracts with synthetic IO.
// The old Ramsey binding stays closed. Its simulation cannot write to disk.
export async function simulateExtensions(db: BudgetLedger, p: Plan, io: IO) {
  return execute(db, p, io, true)
}
async function execute(
  db: BudgetLedger,
  p: Plan,
  io: IO,
  simulation: boolean,
  trace?: Rows,
  names?: readonly string[],
) {
  const key = p.study ?? priorKey
  if (simulation)
    assert(
      db.db.location('main') === null && key === ramsey.key,
      'Simulation requires a private in-memory ledger',
    )
  const remainingStudy = key === balance.key
  const finishing = remainingStudy || key === completion.key
  const finalPanel = finishing || key === study.key
  const pivotStudy = key === pivot.key
  assert(pivotStudy === (p.feedback === 'pivot-v1') && pivotStudy === !!p.structures)
  const recovering = key === hindman.key
  assert(recovering === (p.feedback === 'hindman-v1'))
  const guided = key === redirected.key
  const selecting = key === selection.key
  assert(selecting === (p.feedback === 'selection-v1'))
  const focused = key === counting.key
  const building = key === construction.key
  assert(building === (p.feedback === 'construction-v1'))
  const bounding = key === upperBound.key
  const partialStudy = key === partialUpper.key
  assert(partialStudy === (p.feedback === 'partial-upper-v1'))
  const schema = hash(formatSchema(partialStudy ? 'partial' : 'tactics'))
  const paired = building || bounding || partialStudy
  assert(
    bounding === (p.feedback === 'upper-bound-v1') &&
      (bounding || partialStudy) === !!p.savedConstruction,
  )
  const carried = recovering || paired || focused || guided || key === specialist.key
  assert(focused === !!p.countingParent && (!focused || p.feedback === 'counterexamples-v2'))
  assert(guided === !!p.opening && (!guided || p.feedback === 'counterexamples-v1'))
  const exploring = p.feedback === 'counterexamples-v2'
  const arithmetic = exploring || p.feedback === 'counterexamples-v1'
  const improved =
    recovering || pivotStudy || paired || selecting || arithmetic || p.feedback === 'adaptive-v2'
  const routed = finalPanel || selecting || key === soloFirst.key || carried
  const extended = pivotStudy || routed || key === erdos.key
  const adaptive = extended || simulation
  const limits = recovering
    ? hindman.limits
    : pivotStudy
      ? pivot.limits
      : partialStudy
        ? partialUpper.limits
        : paired
          ? construction.limits
          : selecting
            ? selection.limits
            : focused
              ? counting.limits
              : guided
                ? redirected.limits
                : carried
                  ? specialist.limits
                  : adaptive
                    ? extensionLimits
                    : fixedLimits
  const total = finalPanel
    ? finishing
      ? remainingStudy
        ? balance.total
        : completion.total
      : study.total
    : pivotStudy
      ? pivot.total
      : carried || selecting
        ? limits
        : routed
          ? soloFirst.total
          : extended
            ? erdos.total
            : simulation
              ? { ...ramsey.total, calls: 3 * extensionLimits.calls }
              : key === ramsey.key
                ? ramsey.total
                : historicalTotal
  const rows = () => db.events(key)
  assert.equal(rows().length, 0, 'One-time allowance already bound')
  assert(p.controls && p.policy && p.environment.model === model)
  assert(carried === !!p.handoff && (!improved || routed || pivotStudy))
  if (finalPanel) {
    const expected = remainingStudy ? balance.panel : finishing ? completion.panel : panel
    assert.equal(p.feedback, 'counterexamples-v2')
    assert(names?.length && p.index === hash(names) && p.excludedThreads?.length)
    assert.deepEqual(
      p.targets.map((t) => t.id),
      expected.map(([id]) => id),
    )
    assert.equal(new Set(p.targets.map((t) => t.family)).size, expected.length)
    assert(p.targets.every((t) => t.id === t.decl))
    assert.deepEqual(limits, study.limits)
  } else if (pivotStudy) {
    assert(
      p.excludedThreads?.length &&
        p.targets.length === 2 &&
        new Set(p.targets.map((t) => t.family)).size === 2,
    )
    assert.equal(p.structures!.length, p.targets.length)
    p.targets.forEach((t, i) => {
      const s = p.structures![i]
      assert.deepEqual(splitPlan(t, s.proof, s.facts), s)
    })
    if (db.db.location('main') !== null)
      assert.deepEqual(
        p.targets.map((t) => t.id),
        pivot.ids,
      )
  } else if (routed) {
    if (carried) {
      const h = p.handoff!
      assert(
        improved &&
          h.split.facts.length === (paired ? 2 : 1) &&
          h.threads.length > 0 &&
          h.threads.every(Boolean) &&
          /^[a-f0-9]{64}$/.test(h.parent) &&
          /^[a-f0-9]{64}$/.test(h.source),
      )
      assert.deepEqual(splitPlan(p.targets[0], h.split.proof, h.split.facts), h.split)
    } else assert(names?.length && p.index === hash(names), 'Unsealed reference inventory')
    assert((improved || p.feedback === 'solo-first') && p.targets.length === 1)
    if (recovering) {
      const h = p.handoff!
      assert(
        p.excludedThreads?.length && h.threads.every((id) => p.excludedThreads!.includes(sha(id))),
      )
      assert(p.supportDigest && /^[a-f0-9]{64}$/.test(p.supportDigest))
      if (db.db.location('main') !== null)
        assert(
          p.targets[0].id === hindman.id &&
            hash(h.split) === hindman.split &&
            h.parent === hindman.parent,
        )
    } else if (paired) {
      if (p.savedConstruction) {
        const saved = p.savedConstruction
        assert([saved.ledger, saved.replay].every((id) => /^[a-f0-9]{64}$/.test(id)))
        assert.equal(sha(helper(p.targets[0], p.handoff!.split, 1, saved.proof)), saved.source)
      }
      assert(
        p.excludedThreads?.length &&
          p.handoff!.threads.every((id) => p.excludedThreads!.includes(sha(id))),
      )
      if (db.db.location('main') !== null) assert.equal(hash(p.handoff!.split), construction.split)
    } else if (selecting) {
      assert(p.targets[0].id === p.targets[0].decl)
      if (db.db.location('main') !== null)
        assert(p.excludedThreads?.length && p.targets[0].id === 'Erdos934.erdos_934.variants.h_two')
    } else assert.deepEqual(p.targets[0], { ...soloFirst.target, family: p.targets[0].family })
  } else if (extended) {
    const [t] = p.targets
    assert(
      p.feedback === 'diagnostic-v3' &&
        p.targets.length === 1 &&
        t.id === erdos.id &&
        t.decl === erdos.id &&
        t.goal === erdos.goal &&
        t.module === erdos.module,
    )
  } else if (key === ramsey.key) {
    const [t] = p.targets
    assert(
      p.feedback === 'diagnostic-v2' &&
        p.targets.length === 1 &&
        t.id === ids[1] &&
        t.decl === t.id &&
        t.goal === ramsey.goal &&
        t.module === 'FormalConjectures.Wikipedia.RamseyNumbers' &&
        t.context === '',
    )
  } else {
    assert(
      p.study === undefined &&
        p.targets.length === 3 &&
        new Set(p.targets.map((t) => t.family)).size === 3,
    )
  }
  const scope = hash(p)
  let run = 'block'
  const record = (detail: Record<string, unknown>) => db.record(key, run, detail)
  const last = () => rows().at(-1)!.time
  const next = () => trace?.[rows().length]
  const threads = new Map<string, string>(),
    turns = new Set<string>(),
    workers = new Set<string>()
  record({ plan: p, scope, limits, total, ...(simulation ? { simulation: true } : {}) })
  const start = last()
  const armLimits = limits
  async function attempt(t: Target, arm: Arm) {
    run = t.id + '/' + arm
    const limited = remainingStudy && run === balance.limited
    const limits = limited ? balance.limitedCaps : armLimits
    record({ begin: run })
    const since = last()
    const cumulative = new Map<string, Meter>()
    let calls = 0,
      firstVerifiedMs: number | null = null,
      winner: string | null = null,
      assembly = false,
      helpers = 0
    let verifiedHelper: string | undefined
    let obligations: string[] | undefined
    const guard = () =>
      requireValid(
        last() - since <= limits.seconds * 1000 && last() - start <= total.seconds * 1000,
        'overrun',
      )
    const feedback = new Map<string, string>()
    const patterns = new Map<string, string>()
    const pendingProbes = new Map<string, { source: string; q: Query }>()
    function rejection(role: string, code: string, v: Checked) {
      feedback.set(role, v.feedback ?? v.probe?.feedback ?? v.log.slice(-6400))
      if (!arithmetic) return
      const q = probe(t, code, v, exploring ? 'adaptive' : 'fixed')
      if (q) pendingProbes.set(role, { source: v.source, q })
    }
    const history: Attempt[] = []
    const retired = new Set<string>()
    const invalid = new Map<string, string>()
    let pendingGap: { source: string; split: Split } | undefined
    let delegated = false
    const triedGaps = new Set<string>()
    let offered = false
    function job(role: string, task = '', planning = false, split?: Split): Job {
      return {
        split,
        role,
        prompt: partialStudy
          ? partialPrompt(t, task)
          : prompt(
              t,
              role === 'planner' && (routed ? !planning : calls > 0) ? 'completion' : role,
              selecting && role === 'planner'
                ? 'Attempt a complete proof. Organize a difficult intermediate result as a named top-level have with a self-contained type and its own indented proof. Bind all variables in its type. Use it in the remaining argument. Prove every step, even if uncertain. Do not restate the goal as a lemma.'
                : selecting && role === 'specialist'
                  ? task + '\n' + t.context
                  : task,
              feedback.get(role) ?? '',
              extended,
              routed && planning && calls === 4,
            ),
      }
    }
    async function explore(job: Job, source: string, keys: string[], spareSeconds: () => number) {
      const context = hash([job.role, job.split?.facts ?? t.goal])
      const repeats = remember(patterns, context, source, keys)
      if (repeats.length) {
        record({ repeats, role: job.role, parent: source })
        job.prompt +=
          '\n' +
          (repeats.some((r) => r.key.startsWith('linear '))
            ? 'A previous attempt used the same arithmetic implication. Prove a stronger premise or change the inference.'
            : 'A previous attempt used the same prime ratio pattern. Recheck the bounds or select witnesses differently.')
      }
      if (!job.split || !keys.some((key) => key.startsWith('prime-chain '))) return
      // Each optional check must fit on its own. Never forward an
      // incomplete qualification or consume the reserved writer time.
      const reserve = new Error('construction reserve')
      for (const route of alternatives(t, job.split)) {
        const item = { kind: route.kind, role: job.role, parent: source }
        try {
          const suggestion = await verifyConstruction(t, route, async (q, fresh) => {
            if (spareSeconds() < 380) throw reserve
            return check(q, fresh)
          })
          record({
            construction: {
              ...item,
              source: suggestion?.source ?? null,
              action: suggestion ? 'suggest' : 'withhold',
            },
          })
          if (suggestion) {
            job.prompt += '\n' + suggestion.feedback
            break
          }
        } catch (e) {
          if (e !== reserve) throw e
          record({ construction: { ...item, action: 'skip_reserve' } })
          break
        }
      }
    }
    async function wave(jobs: Job[], perCallTokens = 65000, planning = false) {
      const width = jobs.length
      assert(!jobs.some((j) => retired.has(j.role)))
      if (carried) assert(width === 1 && jobs[0].role === 'specialist')
      const helper = jobs.some((j) => j.role.startsWith('lemma') || j.role === 'specialist')
      const kind = helper ? 'helper' : planning ? 'planner' : 'direct'
      const need = pivotStudy
        ? pivot.reserve
        : building
          ? construction.reserve
          : selecting
            ? helper
              ? specialistReserve
              : repairReserve(width) + specialist.writerSeconds - 900
            : carried
              ? reserveSeconds('helper', 1) + specialist.writerSeconds - 900
              : routed && !helper
                ? repairReserve(width)
                : extended
                  ? reserveSeconds(kind, width)
                  : helper
                    ? 3800
                    : 3000
      const available = db.available(key, run, total, limits)
      if (
        available.calls < width ||
        available.seconds < need ||
        available.tokens < width * perCallTokens
      )
        return []
      // Only spend diagnostic time on a role already selected for another
      // funded turn. Preserve the entire writer and final verification reserve.
      for (const job of jobs) {
        const pending = pendingProbes.get(job.role)
        if (!pending) continue
        pendingProbes.delete(job.role)
        record({ diagnosticCheckpoint: pending.source, role: job.role })
        const seconds = () => Math.min(remaining().seconds, total.seconds - (last() - start) / 1000)
        if (seconds() < need + 3 * 380) {
          record({
            counterexample: { role: job.role, parent: pending.source, action: 'skip_reserve' },
          })
          requireValid(!guided, 'counterexample_reserve')
          continue
        }
        try {
          const decision = await diagnose(t, pending.q, check)
          record({ counterexample: { role: job.role, parent: pending.source, ...decision } })
          if (p.opening)
            requireValid(
              decision.action === 'redirect' &&
                decision.certificate === p.opening.certificate &&
                decision.searches.length === 2 &&
                decision.searches.every((s) => s.status === 'found'),
              'counterexample_mismatch',
            )
          if (decision.action !== 'redirect' && decision.action !== 'projection') continue
          job.prompt += '\n\nController guidance from checked counterexamples\n' + decision.feedback
          if (!exploring || !decision.patterns?.length) continue
          await explore(job, pending.source, decision.patterns, () => seconds() - need)
        } catch (e) {
          if (e instanceof Halt) throw e
          throw new Halt('counterexample_integrity')
        }
      }
      if (arithmetic && db.available(key, run, total, limits).seconds < need) return []
      const specs = jobs.map((j) => ({
        session: run + '/' + j.role,
        reset: !threads.has(run + '/' + j.role),
        prompt: sha(j.prompt),
      }))
      let window: number | undefined
      if (finishing) {
        record({ writerBoundary: calls })
        const left = Math.min(remaining().seconds, total.seconds - (last() - start) / 1000)
        if (left < need) return []
        window = writerSeconds(left, need)
      }
      const ticket = db.reserve({
        campaign: key,
        run,
        at: calls,
        scope,
        width,
        caps: total,
        runCaps: limits,
        minSeconds: need + (window ?? 900) - 900,
        perCallTokens,
        context: { jobs: specs, schema, ...(window ? { writerSeconds: window } : {}) },
      })
      const old = next()
      if (trace) assert(old?.kind === 'settle')
      const charges: Charge[] =
        old?.kind === 'settle'
          ? old.charges.map((c) => c.evidence as Charge)
          : await Promise.all(
              specs.map(async (s, i) => {
                const start = db.now()
                let answer: Answer
                try {
                  answer = await io.write(
                    s.session,
                    jobs[i].prompt,
                    s.reset,
                    window ? ticket.start + window * 1000 : undefined,
                  )
                } catch {
                  answer = { fault: 'writer' }
                }
                if (!meter.safeParse(answer.usage).success)
                  answer = { fault: finishing ? (answer.fault ?? 'meter') : 'meter' }
                return { start, end: db.now(), answer }
              }),
            )
      // Validate the adapter's numbers again on both dispatch and ledger replay.
      // A corrupt count must never release the next wave.
      if (finishing)
        for (const [i, c] of charges.entries()) {
          const a = c.answer
          if (a.fault) continue
          const id = specs[i].session
          try {
            validateTurn(a.usage!, a.cumulative!, cumulative.get(id))
            cumulative.set(id, a.cumulative!)
          } catch {
            c.answer = { fault: 'meter' }
          }
        }
      const pay = db.settle(
        ticket,
        charges.map((c) => ({ tokens: c.answer.usage?.totalTokens ?? null, evidence: c })),
      )
      calls += width
      requireValid(!pay.reason, pay.reason ?? 'overrun')
      for (const [i, c] of charges.entries()) {
        const a = c.answer,
          s = specs[i]
        requireValid(
          meter.safeParse(a.usage).success &&
            !a.fault &&
            a.model === model &&
            a.schema === schema &&
            a.effort === 'xhigh' &&
            a.turn &&
            a.thread &&
            !p.handoff?.threads.includes(a.thread) &&
            (!(selecting || paired || pivotStudy || recovering || finalPanel) ||
              !p.excludedThreads?.includes(sha(a.thread))) &&
            !turns.has(a.turn) &&
            c.start >= ticket.start &&
            c.end >= c.start &&
            c.end <= last() &&
            (s.reset
              ? ![...threads.values()].includes(a.thread)
              : a.thread === threads.get(s.session)),
          'session_integrity',
        )
        threads.set(s.session, a.thread!)
        turns.add(a.turn!)
      }
      guard()
      return charges.map((c) => c.answer)
    }
    async function check(q: Query, fresh = false) {
      const old = next()
      if (trace) assert(old?.kind === 'decision' && old.detail.check)
      const input = old?.kind === 'decision' ? old.detail : undefined
      const begin = db.now()
      let v: Checked
      try {
        if (input?.fault) throw Error(String(input.fault))
        v = input ? (input.data as Checked) : await io.check(q, fresh)
      } catch (err) {
        record({
          check: q,
          fresh,
          fault: String((err as Error).message).slice(0, 750),
          ms: input?.ms ?? db.now() - begin,
        })
        throw new Halt('verifier_fault')
      }
      record({ check: q, fresh, data: v, ms: input?.ms ?? db.now() - begin })
      guard()
      requireValid(
        v.source === sha(q.code) && v.worker && !workers.has(v.worker),
        'checker_integrity',
      )
      if (v.memory) {
        const m = v.memory
        requireValid(
          remainingStudy &&
            !fresh &&
            q.kind === 'full' &&
            !v.ok &&
            !v.receipt &&
            m.name === v.worker &&
            !!officialMemoryReceipt(m.name, m.events, m.start, m.end, q.id, m.status, m.verdict),
          'memory_integrity',
        )
      }
      workers.add(v.worker)
      if (improved && v.probe) {
        requireValid(!v.ok && v.probe.worker && !workers.has(v.probe.worker), 'probe_integrity')
        workers.add(v.probe.worker)
      }
      return v
    }
    async function confirm(q: Query, first: Checked) {
      const second = await check(q, true)
      requireValid(first.ok && second.ok && second.log === first.log, 'confirmation_failed')
    }
    function valid(a: Answer, role: string) {
      try {
        if (a.issue || !a.proof) throw Error()
        const body = safe(t, a.proof)
        if (improved && setupOnly(body)) throw Error()
        invalid.delete(role)
        return body
      } catch {
        const setup = improved && a.proof && setupOnly(a.proof)
        const issue = setup ? 'setup_only' : (a.issue ?? 'restricted')
        feedback.set(
          role,
          setup
            ? 'The last response contained only classical setup. Return a complete tactic proof that closes the goal.'
            : p.feedback
              ? (extended && a.line ? 'Check line ' + a.line + ' of the previous proof. ' : '') +
                ((a.issue === 'command' && a.restriction === 'restricted' && a.trigger
                  ? triggerHint(a.trigger)
                  : undefined) ?? invalidHint(a.issue ?? 'restricted', a.restriction))
              : 'Invalid response. Supply only a valid tactic body within the requested format.',
        )
        record({ invalid: role, issue })
        if (improved && invalid.get(role) === issue) retire(role, issue)
        invalid.set(role, issue)
        return null
      }
    }
    function retire(role: string, reason: string) {
      retired.add(role)
      record({ retired: role, reason })
    }
    const rejected: { session: string; source: string; log: string }[] = []
    function duplicate(role: string, code: string) {
      if (!p.feedback) return false
      const item = { session: role, source: sha(code) }
      if (!repeatedRejections([...rejected, item]).includes(rejected.length)) return false
      const match = rejected.find((x) => x.session === role && x.source === item.source)!
      record({ duplicate: item.source, role })
      if (improved) retire(role, 'duplicate')
      feedback.set(
        role,
        'You repeated a rejected proof byte-for-byte. Change the approach, prove any unavailable reference yourself and return a different script. Earlier rejection: ' +
          match.log.slice(-4800),
      )
      return true
    }
    let lastFull: Checked | undefined
    async function full(
      role: string,
      code: string,
      without: string[] = [],
      patched = false,
    ): Promise<boolean> {
      if (duplicate(role, code)) return false
      const q = query(t, code)
      const v = await check(q, pivotStudy)
      if (pivotStudy) lastFull = v
      if (!v.ok) {
        rejected.push({ session: role, source: v.source, log: v.log })
        if (!patched) rejection(role, code, v)
        if (routed && !patched && !without.length) {
          history.push({ source: v.source, errors: measuredSites(v)?.length })
          if (improved && role === 'planner' && !delegated) {
            const choice = selecting ? selectGap(t, code, v) : null
            if (choice) record({ selection: { source: v.source, reason: choice.reason } })
            const split = choice ? choice.split : gap(t, code, v)
            if (split && !triedGaps.has(hash(split))) pendingGap = { source: v.source, split }
          }
          const fix = !v.probe && repairCandidate(t, code, v.log, names!)
          if (fix) {
            const { code: candidate, ...change } = fix
            record({ repair: { role, parent: v.source, candidate: sha(candidate), ...change } })
            if (await full(role, candidate, [], true)) return true
            feedback.set(
              role,
              v.log.slice(-4400) +
                '\nThe checker also rejected a mechanical edit from ' +
                change.from +
                ' to ' +
                change.to +
                '.',
            )
          }
        }
        return false
      }
      await confirm(q, v)
      firstVerifiedMs ??= last() - since
      const reviewed = await check(q, true)
      requireValid(reviewed.ok && reviewed.log === v.log, 'replay_failed')
      const blank = await check(query(t, direct(t, 'skip')), true)
      requireValid(!blank.ok && blank.log.includes('unsolved goals'), 'blank_accepted')
      if (without.length) {
        const dep = await check(term(t, code, without.length), true)
        requireValid(dep.ok && dep.used, 'unused_dependency')
        for (const [i, d] of without.entries()) {
          const removed = await check(query(t, d), true)
          requireValid(
            !removed.ok && removed.log.includes('Unknown identifier `' + name(i) + '`'),
            'deletion_failed',
          )
        }
      }
      if (!winner) {
        winner = v.source
        assembly = !!without.length
      }
      return true
    }
    async function qualify(s: Split) {
      const v = await check(query(t, conditional(t, s), 'helper'))
      if (!v.ok) {
        feedback.set('planner', v.log.slice(-3200))
        return false
      }
      for (const i of s.facts.keys()) {
        const blank = await check(query(t, helper(t, s, i, 'skip'), 'helper'))
        if (blank.ok || !blank.log.includes('unsolved goals')) return false
        const cut = conditional(t, s).replace('(' + name(i) + ' : ' + s.facts[i] + ')', '')
        const d = await check(query(t, cut, 'helper'))
        if (d.ok || !d.log.includes('Unknown identifier `' + name(i) + '`')) return false
      }
      return true
    }
    async function cooperate() {
      const late = routed && calls === 4
      const first = await wave([job('planner', '', true)], 65000, true)
      if (!first.length) return
      const a = first[0],
        proof = valid(a, 'planner')
      if (!proof) return
      if (!a.facts?.length) return void (await full('planner', direct(t, proof)))
      const s = splitPlan(t, proof, a.facts)
      if (!s || (late && s.facts.length !== 1) || !(await qualify(s))) {
        record({ split: false })
        feedback.set(
          'planner',
          'Proposed split was rejected. Attempt the full original without assuming any facts. ' +
            (feedback.get('planner') ?? ''),
        )
        return
      }
      record({ split: s })
      const bodies = new Map<number, string>()
      for (let round = 0; round < 2 && bodies.size < s.facts.length; round++) {
        const pending = s.facts
          .map((_, i) => i)
          .filter((i) => !bodies.has(i) && !retired.has('lemma' + i))
        if (!pending.length) break
        // Never let a helper wave cross the original six-call checkpoint.
        if (routed && calls + pending.length > fixedLimits.calls) break
        const answers = await wave(pending.map((i) => job('lemma' + i, s.facts[i], false, s)))
        if (!answers.length) break
        for (const [j, answer] of answers.entries()) {
          const i = pending[j],
            role = 'lemma' + i,
            body = valid(answer, role)
          if (!body || /\bpsFact/.test(body)) continue
          const q = query(t, helper(t, s, i, body), 'helper')
          if (duplicate(role, q.code)) continue
          const v = await check(q)
          if (v.ok) {
            await confirm(q, v)
            bodies.set(i, body)
            helpers++
          } else {
            rejected.push({ session: role, source: v.source, log: v.log })
            rejection(role, q.code, v)
          }
        }
      }
      if (bodies.size === s.facts.length) {
        const built = assemble(
          t,
          s,
          s.facts.map((_, i) => bodies.get(i)!),
        )
        if (await full('planner', built.code, built.without)) return
      }
      feedback.set(
        'planner',
        JSON.stringify({
          assignment:
            'Complete the original independently. No assumptions in scope. Inline any useful checked proofs.',
          checked: [...bodies].map(([i, proof]) => ({ fact: s.facts[i], proof })),
          diagnostic: feedback.get('planner'),
          failures: s.facts.map((_, i) => (bodies.has(i) ? null : feedback.get('lemma' + i))),
        }),
      )
    }
    // A certified late reduction needs no further planning or integration call.
    // The same route handles a gap from the current search or a sealed parent.
    async function delegate(candidate: { source: string; split: Split }) {
      const { source, split: s } = candidate
      triedGaps.add(hash(s))
      const accepted = p.savedConstruction
        ? await qualifyUpperBound(t, s, p.savedConstruction, check)
        : await (building ? qualifyPair : qualifyGap)(t, s, check)
      record({ handoff: source, qualified: accepted, split: accepted ? s : false })
      if (!accepted) {
        requireValid(!carried, 'qualification_failed')
        return
      }
      delegated = true
      const role = 'specialist'
      if (recovering) {
        const packet = await hindmanSupport(t, check)
        requireValid(packet && sha(packet) === p.supportDigest, 'signature_drift')
        record({ hindmanSupport: p.supportDigest })
        feedback.set(role, packet!)
      }
      if (p.countingParent) {
        const support = await countingSupport(t, p.countingParent, s, check)
        if (!support) throw new Halt('counting_support_failed')
        requireValid(sha(support) === p.supportDigest, 'counting_support_drift')
        record({ countingSupport: sha(support) })
        feedback.set(role, support)
      }
      if (p.opening) {
        const { proof, rejection: prior, ledger, certificate } = p.opening
        const q = probe(t, helper(t, s, 0, proof), prior)
        if (!q || !/^[a-f0-9]{64}$/.test(ledger) || !/^[a-f0-9]{64}$/.test(certificate))
          throw new Halt('invalid_opening')
        // Give only the first failed body to a fresh thread. The next wave must
        // reproduce the exact checked counterexamples before reserving a turn.
        pendingProbes.set(role, { source: prior.source, q })
        feedback.set(
          role,
          'First rejected tactic body, starting on line 5 of its Lean file. Treat it as failed work.\n' +
            proof,
        )
      }
      // Count the full diagnostic stream before clipping the prompt. An invalid reply or a
      // resource error never resets the counter for consecutive failed repairs.
      let best = Infinity,
        stale = 0
      const index = building ? construction.index : 0
      const task = paired ? constructionTask(t, s, index) : s.facts[index]
      const opened = calls
      function stalled(v?: Checked) {
        if (!recovering && !focused && !selecting && !paired) return false
        const errors = v?.errors ?? null
        if (errors !== null && errors < best) {
          best = errors
          stale = 0
        } else if (calls - opened > 1) stale++
        record({ repairProgress: { errors, stale } })
        if (stale < (recovering ? 1 : 2)) return false
        allocationStop = 'stalled'
        return true
      }
      for (
        let turn = 0;
        turn <
          (selecting
            ? selection.specialists
            : focused || paired || recovering
              ? limits.calls
              : 2) && calls < limits.calls;
        turn++
      ) {
        const [answer] = await wave([job(role, task, false, s)])
        if (!answer) {
          allocationStop = 'reserve'
          break
        }
        if (partialStudy && answer.abstained) {
          requireValid(!answer.proof && !answer.issue, 'invalid_abstention')
          allocationStop = 'abstained'
          record({ abstained: role })
          return
        }
        const proof = valid(answer, role)
        if (partialStudy && (!proof || /\bpsFact/.test(proof))) {
          allocationStop = 'invalid_submission'
          return
        }
        if (retired.has(role)) break
        if (!proof) {
          if (stalled()) break
          continue
        }
        if (/\bpsFact/.test(proof)) {
          if (stalled()) break
          feedback.set(
            role,
            'Use no external assumptions or helper names. Prove the closed lemma directly.',
          )
          continue
        }
        const q = query(t, helper(t, s, index, proof), 'helper')
        if (focused || selecting || paired || recovering) q.countErrors = true
        if (duplicate(role, q.code)) break
        const v = await check(q)
        if (!v.ok) {
          rejected.push({ session: role, source: v.source, log: v.log })
          if (partialStudy) {
            const decision = await decomposeUpper(t, s, proof, v, check)
            record({ decomposition: { parent: v.source, ...decision } })
            if (decision.qualified) obligations = decision.split!.facts
            allocationStop = decision.reason
            return
          }
          rejection(role, q.code, v)
          if (stalled(v)) break
          continue
        }
        await confirm(q, v)
        if (building) {
          const replay = await check(q, true)
          requireValid(replay.ok && replay.log === v.log, 'replay_failed')
          const blank = await check(query(t, helper(t, s, index, 'skip'), 'helper'), true)
          requireValid(!blank.ok && blank.log.includes('unsolved goals'), 'blank_accepted')
          const partial = constructionUse(t, s, proof)
          const dep = await check(partial.use, true)
          requireValid(dep.ok && dep.used, 'unused_dependency')
          const cut = await check(partial.deletion, true)
          requireValid(
            !cut.ok && cut.log.includes('Unknown identifier `' + name(index) + '`'),
            'deletion_failed',
          )
          record({
            verifiedHelper: { parent: source, index, source: v.source, conditional: dep.source },
          })
          verifiedHelper = v.source
          allocationStop = 'verified_helper'
          helpers++
          return
        }
        helpers++
        const saved = p.savedConstruction
        const built = assemble(t, s, saved ? [proof, saved.proof] : [proof])
        record({
          composition: {
            parent: source,
            helper: v.source,
            ...(saved ? { construction: saved.source } : {}),
            original: sha(built.code),
          },
        })
        if (!(await full('planner', built.code, built.without)))
          allocationStop = 'assembly_rejected'
        return
      }
      if (retired.has(role)) allocationStop = 'repeated'
      else if (calls < limits.calls) allocationStop ??= 'specialist_exhausted'
    }
    if (arm === 'cooperative' && !routed) await cooperate()
    const roles = arm === 'independent' ? ['left', 'right'] : [arm === 'solo' ? 'solo' : 'planner']
    let allocationStop: string | undefined
    function remaining() {
      const charges = rows().flatMap((e) => (e.kind === 'settle' && e.run === run ? e.charges : []))
      return {
        calls: limits.calls - calls,
        tokens: limits.tokens - charges.reduce((s, c) => s + c.tokens!, 0),
        seconds: limits.seconds - (last() - since) / 1000,
      }
    }
    // Only this prospective pilot changes the direct stopping boundary.
    let bestDirect = Infinity,
      staleDirect = 0
    if (p.handoff) await delegate(p.handoff)
    const restart: Outcome['pivot'] = { trigger: null, dispatched: false, changed: null }
    if (pivotStudy) {
      const initial: ReturnType<typeof observe>[] = [],
        alternative: typeof initial = []
      let consecutiveInvalid = 0
      while (!winner && calls < limits.calls) {
        const switched = restart.trigger !== null
        const role = switched ? 'alternative' : 'initial'
        const phase = switched ? alternative : initial
        const task =
          switched && !restart.dispatched
            ? redirect(t, initial, restart.trigger!, p.structures![p.targets.indexOf(t)])
            : calls === 0
              ? 'When practical make the central intermediate claim explicit as a typed have with a proof.'
              : ''
        const [answer] = await wave([job(role, task)])
        if (!answer) {
          allocationStop = 'reserve'
          break
        }
        if (switched) restart.dispatched = true
        const body = valid(answer, role)
        if (!body) {
          if (++consecutiveInvalid >= 2) {
            allocationStop = 'invalid_submission'
            break
          }
          continue
        }
        consecutiveInvalid = 0
        const code = direct(t, body)
        // Reusing a rejection requires exact source identity within this target.
        const prior = [...initial, ...alternative].find((x) => x.source === sha(code))
        if (!prior) await full(role, code)
        else record({ duplicate: prior.source, role })
        const observed = prior ?? observe(t, body, lastFull!)
        phase.push(observed)
        const decision = prior
          ? { action: switched ? 'stop' : 'switch', reason: 'duplicate' }
          : decide(phase, switched)
        if (switched) restart.changed = changed(initial, observed)
        record({ route: { role, observed, decision, changed: restart.changed } })
        if (decision.action === 'verified') break
        if (decision.action === 'stop') {
          allocationStop = 'alternative_stalled'
          break
        }
        if (decision.action === 'switch') {
          restart.trigger = decision.reason
          io.close?.()
        }
      }
    }
    while (!pivotStudy && !carried && !winner && calls < limits.calls) {
      if (pendingGap) {
        const candidate = pendingGap
        pendingGap = undefined
        const left = remaining()
        if (selecting ? enoughForGap(left) : canDelegate(left)) {
          await delegate(candidate)
          if (delegated) break
        } else {
          record({ handoff: candidate.source, reason: 'reserve', left })
          if (selecting) {
            allocationStop = 'reserve'
            break
          }
        }
      }
      if (roles.every((r) => retired.has(r))) {
        allocationStop = 'repeated'
        break
      }
      if (selecting) {
        if (staleDirect >= 2) {
          allocationStop = 'stalled'
          break
        }
        if (calls >= selection.direct) {
          allocationStop = 'no_qualified_gap'
          break
        }
      }
      if (
        !selecting &&
        routed &&
        arm === 'cooperative' &&
        !offered &&
        calls >= 2 &&
        calls <= 4 &&
        history.length === calls
      ) {
        const available = remaining()
        const choice = route(history, available)
        record({ route: choice, afterCalls: calls, history, available })
        if (choice === 'split') {
          offered = true
          await cooperate()
          continue
        }
      }
      let selected = roles.filter((r) => !retired.has(r)),
        reserve = 65000
      if (adaptive && calls + (limited ? balance.debit.calls : 0) >= fixedLimits.calls) {
        // Timestamp the observation boundary so shadow replay uses the same remaining time.
        record({ checkpoint: calls })
        const decision = assess(
          rows(),
          run,
          t,
          last(),
          'checked',
          extended,
          limited ? balance.debit : undefined,
        )
        record({ allocation: decision })
        if (!decision.roles.length) {
          allocationStop = decision.reason
          break
        }
        selected = decision.roles.filter((r) => !retired.has(r))
        if (!selected.length) {
          allocationStop = 'repeated'
          break
        }
        reserve = decision.reservedTokens / decision.roles.length
      }
      const answers = await wave(
        selected.map((r) => job(r)),
        reserve,
      )
      if (!answers.length) break
      for (const [i, a] of answers.entries()) {
        const role = selected[i],
          proof = valid(a, role)
        const prior = history.length
        if (proof) await full(role, direct(t, proof))
        if (selecting && !winner) {
          const errors = history.length > prior ? (history.at(-1)?.errors ?? null) : null
          if (errors !== null && errors < bestDirect) {
            bestDirect = errors
            staleDirect = 0
          } else if (calls > 1) staleDirect++
          record({ directProgress: { errors, stale: staleDirect } })
        }
      }
    }
    const result: Outcome = {
      run,
      target: t.id,
      arm,
      ...(pivotStudy ? { pivot: restart } : {}),
      reason: winner
        ? 'verified'
        : improved && allocationStop
          ? allocationStop
          : calls === limits.calls
            ? 'calls_exhausted'
            : (allocationStop ?? 'reserve'),
      solved: !!winner,
      winner,
      assembly,
      helpers,
      ...(verifiedHelper ? { verifiedHelper } : {}),
      ...(obligations ? { obligations } : {}),
      firstVerifiedMs,
      elapsedMs: last() - since,
    }
    record({ result })
    guard()
    io.close?.()
    return result
  }
  try {
    for (const [i, t] of p.targets.entries()) {
      let solved = false
      const arms: Arm[] = pivotStudy
        ? ['adaptive']
        : carried || selecting
          ? ['cooperative']
          : order(sha(t.goal))
      for (const arm of arms) {
        if (remainingStudy && t.id + '/' + arm === balance.finished) continue
        const result = await attempt(t, arm)
        if (building) {
          record(
            result.verifiedHelper
              ? { stop: 'complete', reason: 'verified_helper' }
              : { stop: 'futility', reason: 'no_helper' },
          )
          return progress(db, key)
        }
        if (partialStudy && !result.solved) {
          record({
            stop: result.reason === 'decomposed' ? 'partial' : 'futility',
            reason: result.reason,
          })
          return progress(db, key)
        }
        if (result.solved) solved = true
      }
      if (carried || selecting) {
        const assembled = rows().some((e) => e.kind === 'decision' && e.detail.composition)
        record({
          stop: solved ? 'complete' : 'futility',
          reason: solved
            ? selecting && !assembled
              ? 'verified_direct'
              : 'verified_assembly'
            : 'no_solution',
        })
        return progress(db, key)
      }
      if (!pivotStudy && !finalPanel && !solved && i === 0) {
        record({ stop: 'futility', reason: 'no_first_solution' })
        return progress(db, key)
      }
    }
    record({ stop: 'complete', reason: 'panel_finished' })
  } catch (e) {
    if (!(e instanceof Halt)) throw e
    record({ stop: 'halted', reason: e.message })
  } finally {
    io.close?.()
  }
  return progress(db, key)
}
export async function replayLedger(
  db: BudgetLedger,
  key: string = priorKey,
  names?: readonly string[],
) {
  const rows = db.events(key),
    first = rows[0]
  assert(first?.kind === 'decision')
  assert.equal((first.detail.plan as Plan).study ?? priorKey, key)
  const shadow: BudgetLedger = new BudgetLedger(
    ':memory:',
    () => rows[shadow.events(key).length]?.time ?? rows.at(-1)!.time,
  )
  const never = async (): Promise<never> => {
    throw Error('No external IO in audit')
  }
  try {
    const out = await execute(
      shadow,
      first.detail.plan as Plan,
      { check: never, write: never },
      first.detail.simulation === true,
      rows,
      names,
    )
    assert.deepEqual(shadow.events(key), rows)
    return out
  } finally {
    shadow.close()
  }
}
