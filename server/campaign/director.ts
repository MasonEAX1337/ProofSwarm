import assert from 'node:assert/strict'
import { memoryReceipt, deadlineReceipt } from '../mathlib.ts'
import { BudgetLedger } from '../forecast/ledger.ts'
import type { Limits } from '../forecast/policy.ts'
import { sha } from '../../verifier/official/pins.ts'
import {
  model,
  formatSchema,
  validateTurn,
  SessionFault,
  integrityIssue,
  meter,
  type Turn,
} from '../../benchmarks/minif2f/threads.ts'
import { hash } from './manifest.ts'
import type { Target } from './assembly.ts'
import { replayLog } from './ladder-recovery.ts'
import type { Card } from './director-evidence.ts'
import {
  structuralPrompt,
  directorPrompt,
  researcherPrompt,
  parseDirection,
} from './director-prompts.ts'
import type { Format, Job } from './director-schema.ts'
import { candidate, evaluate, rejection, screen, type Check } from './director-verify.ts'
import { TrialBudget, trialGuide, writerRequest, type TrialLimits } from './trials.ts'
import { certify, derive, requestFrom, symbolicGuide } from './symbolic.ts'
import { investigate, accept, prompt, type Seat, type Strategy } from './tool-search.ts'
import { acceptPeer, peerSearch, peerSystem, type Method } from './swarm.ts'
import type { Receipt } from './program.ts'
export type { Card }
export const recoveryKey = 'director-recovery-01'
export type Plan = {
  protocol?: 'phase-aware-v1'
  peers?: Method
  tools?: Strategy
  experiments?: TrialLimits
  narrow?: string
  exact?: true
  families?: true
  structural?: true
  symbolic?: number
  key: string
  cases: { target: Target; cards: Card[] }[]
  limits: Limits
  total: Limits
  pins: Record<string, unknown>
  excludedThreads?: string[]
}
export type IO = {
  ask: (format: Format, prompt: string, deadline: number, lane?: string) => Promise<Turn>
  program?: (source: string) => Receipt
  check: Check
  stopping?: () => boolean
  admit?: () => Promise<void>
  names?: readonly string[]
  archivedIssues?: ReadonlyMap<string, unknown>
}
type Result = {
  id: string
  reason: string
  cooperation: boolean
  source?: string
  contributors?: string[]
}
type Row = ReturnType<BudgetLedger['events']>[number]
const tokenSlot = 65000
// One verifier at a time. A helper can also trigger assembly, term inspection
// and two deletion controls. Only the first complete proof needs final review.
const secondsPerCheck = 410
function reserve(jobs: Pick<Job, 'mode'>[]) {
  const lemmas = jobs.filter((j) => j.mode === 'lemma').length
  return (
    120 +
    secondsPerCheck *
      (jobs.length +
        2 * lemmas +
        jobs.filter((j) => ['explore', 'integrate', 'repair'].includes(j.mode)).length +
        (lemmas ? 6 : 3))
  )
}
function timestamp(db: BudgetLedger, key: string) {
  return db.events(key).at(-1)!.time
}

export async function conduct(db: BudgetLedger, p: Plan, io: IO) {
  const { key, limits, total } = p
  assert.equal(db.events(key).length, 0, 'Allowance already opened')
  const scope = hash(p)
  const revised = p.protocol === 'phase-aware-v1'
  if (p.peers) {
    assert(revised && io.program && !p.tools && !p.experiments && !p.structural)
    assert(p.cases.length === 1 && !p.cases[0].cards.length)
  }
  if (p.tools) {
    assert(revised && io.program && !p.experiments && !p.structural)
    assert(p.cases.length === 1)
    const carried = p.cases[0].cards
    if (carried.length) {
      assert(p.tools === 'solo' && carried.every((c, i) => c.id === 'w' + (i + 1)))
      assert.deepEqual(
        carried.map((c) => c.status),
        [
          'experiment',
          'experiment',
          'conditional',
          'memory',
          ...(carried.length === 5 ? ['timeout'] : []),
        ],
      )
      for (const card of carried.slice(3)) assert.equal(card.obligation, 'w3.1')
    }
  }
  const persistent = new Map<string, Pick<Turn, 'thread' | 'cumulative'>>()
  const lab = p.experiments ? new TrialBudget(p.experiments) : null
  if (lab) assert(revised)
  if (p.narrow !== undefined) {
    assert(p.narrow.trim() && revised && p.structural && !lab && !p.families && !p.symbolic)
    assert(p.cases.length === 1 && p.cases[0].cards.length === 5)
    assert(p.cases[0].cards.every((c) => c.status === 'symbolic_checked'))
  }
  if (p.structural) assert((lab || p.narrow) && p.cases.every((c) => c.cards.length > 0))
  let symbolicLeft = p.symbolic ?? 0
  if (p.symbolic !== undefined)
    assert(p.structural && Number.isInteger(symbolicLeft) && symbolicLeft >= 1 && symbolicLeft <= 3)
  const branches = lab?.limits.scope === 'branches'
  if (branches)
    assert(
      p.structural && p.symbolic && lab?.limits.policy === 'adaptive-v1' && !lab.limits.opening,
    )
  if (p.exact) assert(p.families)
  if (p.families) assert(branches)
  const challengeLimit = p.exact || p.narrow ? 12000 : p.families ? 8000 : 1200
  const guidance = () => (p.symbolic ? symbolicGuide(symbolicLeft, branches, p.families) : '')
  const opening = lab?.limits.opening
  if (opening) {
    const matches = p.cases.filter((c) => hash(c.target) === opening.target)
    assert(
      matches.length === 1 && matches[0].cards.length > 0,
      'Expected one archived opening target',
    )
  }
  const issues = new Map<string, ReturnType<typeof rejection.parse>>()
  const sessions = new Set<string>(),
    workers = new Set<string>()
  db.record(key, 'study', { plan: p, scope })
  for (const { target: t, cards: initial } of p.cases) {
    const cards = structuredClone(initial),
      history: string[] = []
    const run = t.id
    let at = 0,
      writers = 0
    const record = (detail: Record<string, unknown>) => db.record(key, run, detail)
    const available = () => db.available(key, run, total, limits, true)
    function boundary() {
      record({ boundary: at })
      // Stamp the decision before computing the prompt so replay uses the same clock.
      return available()
    }
    let found = false
    function compute(
      text: string,
      id: string,
      owner: 'director' | 'writer' | 'opening',
      job: Job,
      cost?: number,
    ) {
      if (!lab) return false
      const submitted = lab.read(text)
      if (!submitted) return false
      const request = submitted.request ?? null
      record({ experimentStart: { id, owner, request } })
      const result =
        available().seconds < 60 ? { status: 'unavailable', steps: 0 } : lab.submit(submitted)
      record({ experiment: { id, owner, request, result } })
      if (p.structural && result.status === 'candidate') found = true
      assert(available().seconds >= 0, 'Time overrun')
      const card: Card = {
        id,
        mode: job.mode,
        sources: [...job.sources],
        status: 'experiment',
        ...(p.structural && owner === 'writer'
          ? { finding: text.split('\n').slice(1).join('\n') }
          : {}),
        feedback: 'Numerical experiment only. ' + JSON.stringify({ request, result }),
        ...(cost !== undefined ? { cost } : {}),
      }
      cards.push(card)
      return true
    }
    const check: Check = async (q, fresh = false) => {
      record({ verifying: sha(q.code) })
      assert(available().seconds >= secondsPerCheck, 'Verification reserve exhausted')
      const began = timestamp(db, key)
      const data = await io.check(q, fresh).catch(() => {
        record({ check: q, fresh, fault: 'verifier_unavailable' })
        throw Error('Verifier unavailable')
      })
      record({ check: q, fresh, data })
      assert(available().seconds >= 0 && data.source === sha(q.code))
      if (data.deadline) {
        const d = data.deadline
        assert(
          !fresh &&
            !data.ok &&
            !data.memory &&
            d.name === data.worker &&
            ['full', 'helper'].includes(q.kind),
        )
        assert(
          d.start >= began &&
            d.end <= timestamp(db, key) &&
            d.timeout <= 360000 &&
            d.start + d.timeout >= began + 360000,
        )
        assert.deepEqual(deadlineReceipt(d.name, d.events, d.start, d.end, d.timeout), d)
      }
      if (q.kind === 'helper' && data.memory) {
        const m = data.memory
        assert(
          !fresh && !data.ok && m.status === 137 && m.verdict === null && data.worker === m.name,
        )
        assert(m.start >= began && m.end <= timestamp(db, key))
        assert(memoryReceipt(m.name, m.events, m.start, m.end), 'Invalid helper memory evidence')
      }
      for (const w of [data.worker, ...(data.probe ? [data.probe.worker] : [])]) {
        assert(w && !workers.has(w), 'Worker reused')
        workers.add(w)
      }
      return data
    }
    async function symbolic(card: Card) {
      if (!p.symbolic || card.status !== 'challenge' || !card.finding?.startsWith('derive ')) return
      const request = requestFrom(card.finding)
      record({ symbolicRequest: { id: card.id, request } })
      const complete = (
        status: 'unsupported' | 'denied' | 'rejected' | 'verified',
        feedback: string,
      ) => {
        record({ symbolic: { id: card.id, status } })
        card.status = status === 'verified' ? 'symbolic_checked' : 'symbolic_failed'
        card.feedback = feedback
      }
      if (!symbolicLeft || available().seconds < 3 * secondsPerCheck + 120)
        return complete(
          'denied',
          'No symbolic slot or insufficient time for all three verification checks.',
        )
      --symbolicLeft
      let r
      try {
        r = derive(request)
      } catch {
        return complete(
          'unsupported',
          'Unsupported expression or inconclusive elimination. No theorem checked.',
        )
      }
      const outcome = await certify(t, r, check)
      if (outcome.status === 'rejected')
        return complete('rejected', 'Lean rejected the generated helper. ' + outcome.diagnostic)
      complete(
        'verified',
        'Lean-checked conditional statement only. ' + outcome.fact + ' Source ' + outcome.source,
      )
    }
    async function wave(
      format: Format,
      prompts: string[],
      jobs: Job[],
      protect: number,
      width: number,
      seats?: Seat[],
      perCallTokens = tokenSlot,
    ) {
      await io.admit?.()
      const ticket = db.reserve({
        campaign: key,
        run,
        at,
        scope,
        caps: total,
        runCaps: limits,
        width: prompts.length,
        perCallTokens,
        minSeconds: protect + 300,
        context: {
          format,
          prompts,
          jobs,
          ...(format === 'peer'
            ? { systems: seats!.map(({ lane }) => hash(peerSystem(p.peers!, lane))) }
            : {}),
          ...(seats ? { lanes: seats.map((s) => s.lane) } : {}),
        },
      })
      at += prompts.length
      const deadline = ticket.deadline - protect * 1000
      const answers = await Promise.all(
        prompts.map(async (prompt, i) => {
          try {
            const lane = seats?.[i].lane
            const previous = lane ? persistent.get(lane) : undefined
            const turn = await io.ask(format, prompt, deadline, lane)
            validateTurn(turn.usage, turn.cumulative, previous?.cumulative)
            const { thread, turn: id, effort, model: m, schema, usage } = turn
            if (
              m !== model ||
              p.excludedThreads?.includes(sha(thread)) ||
              effort !== 'xhigh' ||
              schema !== hash(formatSchema(format)) ||
              ![thread, id].every((x) => /^[a-f0-9]{64}$/.test(x)) ||
              sessions.has(id) ||
              (previous ? previous.thread !== thread : sessions.has(thread)) ||
              thread === id
            )
              throw new SessionFault('identity', usage)
            sessions.add(thread)
            sessions.add(id)
            if (lane) persistent.set(lane, { thread, cumulative: turn.cumulative })
            const trial =
              lab && format === 'researcher'
                ? writerRequest(turn.response, p.structural, !!lab.limits.policy, challengeLimit)
                : null
            const review =
              !trial && revised && format === 'researcher'
                ? screen(t, jobs[i], turn.response, challengeLimit)
                : undefined
            const action = seats
              ? (format === 'peer' ? acceptPeer : accept)(t, seats[i], turn.response)
              : undefined
            const accepted = action
              ? action.data
              : (trial ??
                (format === 'director'
                  ? parseDirection(turn.response, width, t, cards)
                  : review
                    ? review.data
                    : candidate(t, jobs[i], turn.response)))
            // Rejected content never enters the ledger. On replay the fixed
            // category is the only surviving observation about rejected bytes.
            let issue = action?.issue ?? review?.issue
            if (issue && turn.response === '' && io.archivedIssues?.has(id)) {
              issue = rejection.parse(io.archivedIssues.get(id))
            }
            if (issue) issues.set(id, issue)
            return {
              tokens: usage.totalTokens,
              evidence: {
                turn: { ...turn, response: accepted ? JSON.stringify(accepted) : '' },
                ...(issue ? { issue } : {}),
              },
            }
          } catch (e) {
            const u = e instanceof SessionFault ? meter.safeParse(e.usage).data : null
            return {
              tokens: u?.totalTokens ?? null,
              evidence: {
                fault: e instanceof SessionFault ? (e.issue ?? 'session') : 'transport',
                ...(u ? { usage: u } : {}),
              },
            }
          }
        }),
      )
      const settled = db.settle(ticket, answers)
      if (settled.reason) throw Error(settled.reason)
      assert(timestamp(db, key) <= deadline + 30000, 'Session deadline')
      return answers.map((a) => {
        assert('turn' in a.evidence && a.evidence.turn, 'Session integrity failure')
        return a.evidence.turn
      })
    }
    async function solve(): Promise<Result> {
      if (p.peers)
        return peerSearch({
          strategy: p.peers,
          target: t,
          check,
          boundary,
          record,
          workers,
          issues,
          slot: tokenSlot,
          secondsPerCheck,
          names: io.names ?? [],
          program: io.program!,
          stopping: () => !!io.stopping?.(),
          send: (seats, prompts, protect, reserve) =>
            wave('peer', prompts, [], protect, 0, seats, reserve),
        })
      if (p.tools)
        return investigate({
          strategy: p.tools,
          initial: cards,
          target: t,
          check,
          boundary,
          record,
          workers,
          issues,
          slot: tokenSlot,
          secondsPerCheck,
          names: io.names ?? [],
          program: io.program!,
          stopping: () => !!io.stopping?.(),
          send: (seats, left, protect) =>
            wave(
              'investigator',
              seats.map((s) => prompt(t, s, left)),
              seats.flatMap((s) => (s.task ? [s.task] : [])),
              protect,
              0,
              seats,
            ),
        })
      let fallback: Job | undefined
      const stop = (reason: string) => ({ id: run, reason, cooperation: false })
      if (opening && hash(t) === opening.target) {
        if (io.stopping?.()) return stop('operator_stop')
        const brief = 'experiment ' + JSON.stringify(opening.request)
        assert(
          compute(brief, 'x0', 'opening', {
            mode: 'challenge',
            sources: [],
            brief,
            obligation: '',
          }),
        )
      }
      while (true) {
        if (found) return stop('numerical_candidate')
        const left = boundary()
        if (io.stopping?.()) return stop('operator_stop')
        const width = Math.min(
          p.narrow && history.length ? 1 : p.exact || p.narrow ? 2 : 3,
          left.calls - 1,
          Math.floor(left.tokens / tokenSlot) - 1,
        )
        let jobs: Job[]
        let repairIndex = -1
        if (fallback && width === 0) {
          jobs = [fallback]
          fallback = undefined
          record({ lastCall: jobs[0] })
        } else if (width < 1 || left.seconds < reserve([{ mode: 'repair' }]) + 750)
          return stop('reserve')
        else if (!cards.length) {
          jobs = Array.from({ length: 2 }, () => ({
            mode: 'explore',
            sources: [],
            obligation: '',
            brief: 'Find an independent complete proof. Test crucial assumptions first.',
          }))
        } else {
          const prompt =
            guidance() +
            (lab ? trialGuide(lab, 'brief') : '') +
            (p.structural ? structuralPrompt : directorPrompt)(
              t,
              cards,
              { ...left, calls: left.calls - 1 },
              width,
              history,
              undefined,
              !!p.symbolic,
              branches,
              p.families,
              p.exact,
              p.narrow,
            )
          const [director] = await wave(
            'director',
            [prompt],
            [],
            reserve([{ mode: 'repair' }]) + 420,
            width,
          )
          const decision = parseDirection(director.response, width, t, cards)
          if (
            !decision ||
            (p.structural &&
              (decision.lastCall !== 'none' || decision.jobs.some((j) => j.mode !== 'challenge')))
          )
            return stop('invalid_direction')
          record({ decision })
          history.push(JSON.stringify(decision))
          fallback = undefined
          if (decision.lastCall !== 'none') repairIndex = Number(decision.lastCall.at(-1)) - 1
          jobs = decision.jobs.map((job, i) => {
            const id = 'x' + at + '-' + (i + 1)
            if (found || !compute(job.brief, id, 'director', job)) return job
            return { ...job, sources: [...job.sources, id] }
          })
          if (found) return stop('numerical_candidate')
          if (!jobs.length) return stop('director_stop')
        }
        const now = boundary()
        if (io.stopping?.()) return stop('operator_stop')
        const protect = reserve(jobs)
        if (
          now.calls < jobs.length ||
          now.tokens < jobs.length * tokenSlot ||
          now.seconds < protect + 330
        )
          return stop('reserve')
        const replies = await wave(
          'researcher',
          jobs.map(
            (j) =>
              guidance() +
              (lab ? trialGuide(lab, 'finding') : '') +
              (p.structural
                ? structuralPrompt(
                    t,
                    cards,
                    now,
                    width,
                    history,
                    j,
                    !!p.symbolic,
                    branches,
                    p.families,
                    p.exact,
                    p.narrow,
                  )
                : researcherPrompt(t, cards, j, revised)),
          ),
          jobs,
          protect,
          width,
        )
        for (const [i, a] of replies.entries()) {
          const n = cards.length
          const id = 'w' + ++writers
          const trial = lab
            ? writerRequest(a.response, p.structural, !!lab.limits.policy, challengeLimit)
            : null
          const win =
            trial && compute(trial.finding, id, 'writer', jobs[i], a.usage.totalTokens)
              ? undefined
              : await evaluate(
                  t,
                  cards,
                  jobs[i],
                  id,
                  a.response,
                  a.usage.totalTokens,
                  io.names ?? [],
                  check,
                  issues.get(a.turn),
                  challengeLimit,
                )
          if (p.symbolic) await symbolic(cards[n])
          record({ cards: cards.slice(n) })
          if (i === repairIndex) {
            const j = jobs[i],
              c = cards[n]
            const sameLemma = j.mode === 'lemma' && c.status !== 'checked'
            fallback = {
              mode: sameLemma ? 'lemma' : 'repair',
              obligation: sameLemma ? j.obligation : '',
              sources: [...j.sources, ...cards.slice(n).map((x) => x.id)],
              brief:
                'Final turn on this branch. Use the new diagnostics, retain valid work and correct the underlying issue. Prior assignment: ' +
                j.brief,
            }
          }
          if (found) return stop('numerical_candidate')
          if (win) return { id: run, reason: 'verified', ...win }
        }
      }
    }
    const result = await solve().catch((err) => {
      record({ fault: 'campaign_interrupted' })
      throw err
    })
    record({ result })
    assert(available().seconds >= 0, 'Time overrun')
    if (result.reason === 'operator_stop') break
  }
  db.record(key, 'study', { closed: scope })
  return report(db, key)
}

export function report(db: BudgetLedger, key: string) {
  const rows = db.events(key)
  let calls = 0,
    knownTokens = 0,
    unknown = 0,
    pending = 0,
    cached = 0,
    reasoning = 0,
    directors = 0,
    verifierMs = 0
  const results: Result[] = []
  const experiments = {
    completed: 0,
    incomplete: 0,
    denied: 0,
    steps: 0,
    elapsedMs: 0,
    unsupported: 0,
    comparisons: 0,
    residue: 0,
    pairs: 0,
  }
  const tools = { executed: 0, data: 0, empty: 0, failed: 0, format: 0, limit: 0, elapsedMs: 0 }
  const symbolic = { verified: 0, rejected: 0, unsupported: 0, denied: 0 }
  const rejections: string[] = []
  const progress = { commentary: 0, partial: 0 }
  const charges = new Map<
    string,
    {
      id: string
      calls: number
      tokens: number | null
      start: number
      elapsedMs: number
      verifierMs: number
    }
  >()
  let fault: string | null = null
  const decisions: { id: string; modes: string[]; reason: string }[] = []
  let previous = 0
  for (const r of rows) {
    const id = r.kind === 'reserve' ? r.request.run : r.run
    const a = charges.get(id) ?? {
      id,
      calls: 0,
      tokens: 0,
      start: r.time,
      elapsedMs: 0,
      verifierMs: 0,
    }
    if (id !== 'study') charges.set(id, a)
    a.elapsedMs = r.time - a.start
    if (r.kind === 'reserve') {
      a.calls += r.request.width
      pending += r.request.width
      calls += r.request.width
      if (
        r.request.context.format === 'director' ||
        (r.request.context.lanes as string[] | undefined)?.includes('director')
      )
        directors++
    } else if (r.kind === 'settle') {
      fault ??= r.halt ?? null
      pending -= r.charges.length
      for (const c of r.charges) {
        a.tokens = a.tokens === null || c.tokens === null ? null : a.tokens + c.tokens
        if (c.tokens === null) unknown++
        else knownTokens += c.tokens
        const evidence = c.evidence as { turn?: Turn; usage?: Turn['usage'] }
        if (c.evidence?.issue) rejections.push(rejection.parse(c.evidence.issue))
        if (evidence?.turn?.progress) {
          progress.commentary += evidence.turn.progress.commentary
          progress.partial += evidence.turn.progress.partial
        }
        const u = evidence?.turn?.usage ?? evidence?.usage
        cached += u?.cachedInputTokens ?? 0
        reasoning += u?.reasoningOutputTokens ?? 0
      }
    } else {
      if (r.detail.tool) {
        const receipt = r.detail.tool as Receipt
        tools.executed++
        tools[receipt.status]++
        tools.elapsedMs += receipt.ms
      }
      if (r.detail.symbolic) {
        const { status } = r.detail.symbolic as { status: keyof typeof symbolic }
        assert(Object.hasOwn(symbolic, status))
        symbolic[status]++
      }
      if (r.detail.experiment) {
        const { result } = r.detail.experiment as {
          result: {
            status: string
            steps: number
            strategy?: { compared: number; selected: 'direct' | 'residue' | 'pairs' }
          }
        }
        if (result.status === 'unsupported') experiments.unsupported++
        if (result.strategy?.compared) {
          experiments.comparisons++
          if (result.strategy.selected === 'residue') experiments.residue++
          if (result.strategy.selected === 'pairs') experiments.pairs++
        }
        if (result.status === 'unavailable') experiments.denied++
        else if (
          result.status === 'window' ||
          result.status === 'budget' ||
          result.status === 'unsupported'
        )
          experiments.incomplete++
        else experiments.completed++
        experiments.steps += result.steps
        experiments.elapsedMs += r.time - previous
      }
      if (r.detail.fault) fault ??= String(r.detail.fault)
      if (r.detail.result) results.push(r.detail.result as Result)
      const d = r.detail.decision as { reason: string; jobs: Job[] }
      if (d) decisions.push({ id: r.run, modes: d.jobs.map((j) => j.mode), reason: d.reason })
      if (r.detail.check) {
        verifierMs += r.time - previous
        a.verifierMs += r.time - previous
      }
    }
    previous = r.time
  }
  const last = rows.at(-1)
  if (last && pending) {
    const row = rows.findLast((x) => x.kind === 'reserve')
    if (row?.kind === 'reserve') charges.get(row.request.run)!.tokens = null
  }
  return {
    key,
    fault,
    assignments: Array.from(charges.values()),
    ...(tools.executed ? { tools } : {}),
    experiments,
    symbolic,
    progress,
    rejections,
    ledger: last?.digest,
    closed: last?.kind === 'decision' && !!last.detail.closed,
    calls,
    directors,
    tokens: unknown || pending ? null : knownTokens,
    knownTokens,
    cached,
    reasoning,
    unknown,
    pending,
    elapsedMs: last ? last.time - rows[0].time : 0,
    verifierMs,
    results,
    decisions,
  }
}

// Replay the entire controller with archived, sanitized responses. Validate
// causal order, prompts, reservations, charges and exact queries before Lean.
export async function audit(
  db: BudgetLedger,
  p: Plan,
  independent?: Check,
  names: readonly string[] = [],
  mode: 'closed' | 'interrupted' | 'program-interrupted' = 'closed',
) {
  const rows = db.events(p.key)
  const status = report(db, p.key)
  const interrupted = mode === 'interrupted'
  let interruption: string | undefined
  let missingSource: string | undefined
  if (mode === 'program-interrupted') {
    const last = rows.at(-1),
      started = rows.at(-2)
    assert(
      p.peers &&
        !status.closed &&
        !status.pending &&
        status.tokens !== null &&
        status.results.length === 0,
    )
    assert(
      status.fault === 'campaign_interrupted' &&
        last?.kind === 'decision' &&
        last.detail.fault === status.fault,
    )
    assert(
      started?.kind === 'decision' &&
        started.run === last.run &&
        started.detail.executing &&
        typeof started.detail.source === 'string',
    )
    missingSource = started.detail.source
    interruption = 'missing_program_receipt'
  } else if (interrupted) {
    // Only a final, fully settled session integrity fault is reviewable.
    // Never infer a missing charge, reconstruct a discarded answer or resume.
    const last = rows.at(-1),
      settlement = rows.at(-2)
    assert(!status.closed && !status.pending && status.tokens !== null)
    assert(last?.kind === 'decision' && last.detail.fault === 'campaign_interrupted')
    assert(settlement?.kind === 'settle' && settlement.run === last.run && !settlement.halt)
    const bad = settlement.charges.filter((c) => c.evidence?.fault)
    assert.equal(bad.length, 1)
    interruption = integrityIssue.parse(bad[0].evidence!.fault)
    assert.equal(meter.parse(bad[0].evidence!.usage).totalTokens, bad[0].tokens)
  } else assert(status.closed, 'Incomplete campaign')
  const shadow: BudgetLedger = new BudgetLedger(
    ':memory:',
    (): number => rows[shadow.events(p.key).length]?.time ?? rows.at(-1)!.time,
  )
  const checks = rows.filter(
    (e): e is Extract<Row, { kind: 'decision' }> => e.kind === 'decision' && !!e.detail.check,
  )
  const programs = rows.flatMap((r) =>
    r.kind === 'decision' && r.detail.tool ? [r.detail.tool as Receipt] : [],
  )
  const turns = rows.flatMap((e) => (e.kind === 'settle' ? e.charges : []))
  let i = 0
  try {
    const run = conduct(shadow, p, {
      names,
      program: (code) => {
        const saved = programs.shift()
        if (saved) return saved
        // Reconstruct the precise failure boundary without inventing output.
        assert.equal(sha(code), missingSource)
        throw Error('Missing archived program receipt')
      },
      archivedIssues: new Map(
        turns.flatMap((c) =>
          c.evidence?.issue ? [[(c.evidence.turn as Turn).turn, c.evidence.issue] as const] : [],
        ),
      ),
      stopping: () => {
        const next = rows[shadow.events(p.key).length]
        return (
          next?.kind === 'decision' &&
          (next.detail.result as Result | undefined)?.reason === 'operator_stop'
        )
      },
      ask: async () => {
        const evidence = turns.shift()!.evidence!
        if (interrupted && evidence.fault) {
          throw new SessionFault(
            'turn-integrity',
            meter.parse(evidence.usage),
            integrityIssue.parse(evidence.fault),
          )
        }
        return evidence.turn as Turn
      },
      check: async (q, fresh) => {
        const r = checks[i++].detail
        assert.deepEqual(q, r.check)
        assert.equal(fresh, r.fresh)
        return r.data as Awaited<ReturnType<Check>>
      },
    })
    if (missingSource) await assert.rejects(run, /Missing archived program receipt/)
    else if (interrupted) await assert.rejects(run, /Session integrity failure/)
    else await run
    assert.equal(programs.length, 0)
    assert.equal(turns.length, 0)
    assert.equal(i, checks.length)
    assert.equal(
      shadow.events(p.key).at(-1)?.digest,
      rows.at(-1)?.digest,
      'Ledger reconstruction mismatch',
    )
  } finally {
    shadow.close()
  }
  const workers = new Set(
    checks.flatMap((r) => {
      const v = r.detail.data as Awaited<ReturnType<Check>>
      return [v.worker, v.probe?.worker]
    }),
  )
  const receipts = []
  if (independent)
    for (const r of checks) {
      const old = r.detail.data as Awaited<ReturnType<Check>>
      const v = await independent(r.detail.check as Parameters<Check>[0], true)
      for (const w of [v.worker, ...(v.probe ? [v.probe.worker] : [])]) {
        assert(w && !workers.has(w))
        workers.add(w)
      }
      assert.equal(v.source, old.source)
      assert.equal(v.ok, old.ok)
      assert.equal(v.used, old.used)
      assert.equal(!!v.memory, !!old.memory)
      assert.equal(!!v.deadline, !!old.deadline)
      assert.equal(replayLog(v.log), replayLog(old.log))
      receipts.push(v)
    }
  return { ledger: rows.at(-1)!.digest, receipts, ...(interruption ? { interruption } : {}) }
}
