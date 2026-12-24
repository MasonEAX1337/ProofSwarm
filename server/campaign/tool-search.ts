import assert from 'node:assert/strict'
import type { Limits } from '../forecast/policy.ts'
import { sha } from '../../verifier/official/pins.ts'
import type { Turn } from '../../benchmarks/minif2f/threads.ts'
import type { Target } from './assembly.ts'
import type { Card } from './director-evidence.ts'
import { obligation } from './director-evidence.ts'
import { investigation, type Investigation, type Job } from './director-schema.ts'
import { statement, parseDirection } from './director-prompts.ts'
import { screen, evaluate, type Check } from './director-verify.ts'
import { receipt, validProgram, type Receipt } from './program.ts'

export type Strategy = 'director' | 'solo' | 'parallel' | 'selective'
export type Seat = {
  lane: string
  cards: Card[]
  task?: Job
  width: number
  offer?: boolean
  paired?: boolean
}
export const instructions = `Solve the exact original. Choose one action per turn. Every turn costs a call, including planning and failed attempts. The last call should submit a proof when feasible. Use empty strings and arrays for unused fields. In finding (≤1200 characters) explain what you tested, which output you used and why, or the bottleneck.
program: submit deterministic Python 3.12 source (≤8192 UTF-8 bytes) in program to test a mathematical idea. No shell, files, network, subprocesses or inputs. Standard library only. 12 CPU seconds, 256 MiB. Print one JSON array of safe integers or nested nonempty arrays (depth ≤5, ≤4096 characters), or [] for no result. No strings or floats. The controller returns the observation before the next decision. Check it independently in Lean. Refine the program, change strategy or go directly to a proof. Never hardcode guessed output.
proof: submit full Lean tactics in proof. Start directly with a tactic after := by, omit the initial by. Use local have, let, letI and classical when needed. Inline lemmas. No comments, commands, placeholders, meta, strings, tabs, #, @, « », set_option, native_decide, exact? or declarations. ≤500 lines and 32000 characters. 4000000 heartbeats. Direct drafts start at source line 5 with two extra spaces. Use feedback to repair a promising draft.
decompose: supply 1-2 closed Lean propositions in facts (one line each, ≤950 chars, no :=, by, psFact or semicolons) and the original proof using every corresponding hypothesis psFact1, psFact2. Only this action can assume facts.
lemma: set obligation to an open conditional card ID dot 1-based fact index, e.g. w2.1, and supply a proof of ONLY that fact with no assumptions. Completed splits are assembled and checked automatically.
stop: end your search if no worthwhile move remains. Only a verified original scores.\n`

export function prompt(t: Target, seat: Seat, left: Limits) {
  const { lane, task, cards, width } = seat
  const role =
    seat.paired && task
      ? (lane === 'selective' ? 'Continue as the persistent solver. ' : 'One-turn specialist. ') +
        'Submit only a lemma for ' +
        task.obligation +
        ' with no assumptions. The other branch is being worked separately. If blocked, stop with findings. ' +
        JSON.stringify(task)
      : seat.offer
        ? 'You are the persistent solver. Work alone by default. If two independent substantial facts both need real work, you may request one parallel specialist inside decompose. Put the fact you will prove first and the other second. Set obligation to "2" on that decompose action and explain the independent routes in finding. Otherwise leave obligation empty on decompose. Only a checked split with sufficient budget activates the pair. Never use delegate. Do not split easy repairs or force a split.'
        : task
          ? 'One-turn specialist. Follow this assignment, returning a proof, lemma, decomposition, program or a stop with findings. ' +
            JSON.stringify(task)
          : lane === 'director'
            ? 'You are the research director. You may solve directly or delegate.'
            : 'You are a persistent independent solver. No delegation.'
  const guide = width
    ? 'delegate: choose 1 to ' +
      width +
      ' simultaneous one-call specialists in jobs. Each job needs a concrete brief ≤1800 characters, 0-6 distinct visible card IDs in sources and an empty obligation except for lemma. Modes are explore (no sources), repair, integrate, challenge, decompose or lemma. Each specialist sees only the statement, assignment and selected evidence. Delegate only when complementary work justifies the cost.'
    : 'Leave jobs empty.'
  return (
    statement(t, true) +
    instructions +
    role +
    '\n' +
    guide +
    '\nBudget before this wave (shared across concurrent calls): ' +
    JSON.stringify(left) +
    '\nEvidence: ' +
    JSON.stringify(cards)
  )
}

function job(a: Investigation, seat: Seat): Job {
  return {
    mode: a.action === 'proof' ? 'repair' : a.action === 'lemma' ? 'lemma' : 'decompose',
    obligation: a.action === 'lemma' ? a.obligation : '',
    brief: seat.task?.brief ?? 'Self-directed',
    sources: seat.cards.map((c) => c.id),
  }
}
// A rejected model response is discarded before settlement. Only validated actions
// can supply source, and program observations never become proof submissions.
export function accept(t: Target, seat: Seat, text: string) {
  try {
    const a = investigation.parse(JSON.parse(text))
    const { action, program, proof, facts, finding, jobs, obligation: id } = a
    assert(finding.length <= 1200)
    if (action !== 'delegate') assert(!jobs.length)
    if (action !== 'program') assert(!program)
    if (seat.paired)
      assert(action === 'stop' || (action === 'lemma' && id === seat.task?.obligation))
    if (action !== 'lemma' && id)
      assert(
        action === 'decompose' && seat.offer && id === '2' && facts.length === 2 && finding.trim(),
      )
    if (action !== 'decompose') assert(!facts.length)
    if (action === 'program' || action === 'delegate' || action === 'stop') {
      assert(!proof)
      if (action === 'program') assert(validProgram(program))
      if (action === 'delegate')
        assert(
          jobs.length &&
            seat.lane === 'director' &&
            parseDirection(
              JSON.stringify({ jobs, reason: finding, lastCall: 'none' }),
              seat.width,
              t,
              seat.cards,
            ),
        )
      return { data: a }
    }
    if (action === 'lemma') {
      obligation(seat.cards, id, t)
      assert(!seat.cards.some((c) => c.status === 'checked' && c.obligation === id))
    }
    const result = screen(t, job(a, seat), JSON.stringify({ proof, facts, finding }))
    return result.data ? { data: { ...a, ...result.data } } : { issue: result.issue }
  } catch {
    return { issue: 'schema' as const }
  }
}

export type Search = {
  initial: Card[]
  strategy: Strategy
  target: Target
  boundary: () => Limits
  stopping: () => boolean
  send: (seats: Seat[], left: Limits, protect: number) => Promise<Turn[]>
  check: Check
  program: (source: string) => Receipt
  record: (detail: Record<string, unknown>) => void
  issues: ReadonlyMap<string, string>
  workers: Set<string>
  names: readonly string[]
  slot: number
  secondsPerCheck: number
}
export async function investigate(s: Search) {
  const { target: t, strategy, record } = s
  const main = s.initial
  let lanes = strategy === 'parallel' ? ['parallel-a', 'parallel-b'] : [strategy as string]
  const privateCards = new Map(
    lanes.map((l) => [l, strategy === 'parallel' ? ([] as Card[]) : main]),
  )
  const owner = new Map<string, string>()
  let tasks: Job[] = []
  let requested: Card | undefined
  let usedPair = false
  for (const card of main) owner.set(card.id, 'solo')
  let at = main.length
  const stop = (reason: string) => ({ id: t.id, reason, cooperation: false })
  function reserveSeconds(width: number, lemmas: number) {
    return 120 + s.secondsPerCheck * (2 * width + lemmas + (lemmas ? 6 : 3))
  }
  function reserve(cards: Card[][]) {
    // One proof can trigger final controls. Each other attempt may also need
    // a confirmation and failed assembly. Reserve the worst visible action.
    const lemmas = cards.filter((cs) => cs.some((c) => c.status === 'conditional')).length
    return reserveSeconds(cards.length, lemmas)
  }
  while (lanes.length) {
    const left = s.boundary()
    if (s.stopping()) return stop('operator_stop')
    const capacity = Math.min(left.calls, Math.floor(left.tokens / s.slot))
    if (capacity < 1 || tasks.length > capacity) return stop('reserve')
    let seats: Seat[]
    // Both writers may need confirmation, assembly and deletion controls.
    // Recompute after checking the split and leave one call slot for repair.
    const pairSeconds = reserveSeconds(2, 2) + 330
    const canPair = capacity >= 3 && left.seconds >= pairSeconds
    if (requested) {
      const parent = requested
      requested = undefined
      const launch = canPair && !usedPair
      record({ pair: { parent: parent.id, launch, capacity, seconds: left.seconds } })
      if (launch) {
        usedPair = true
        const branch = (index: number): Seat => ({
          lane: index === 1 ? 'selective' : 'specialist-' + (at + 2),
          width: 0,
          paired: true,
          task: {
            mode: 'lemma',
            sources: [parent.id],
            obligation: parent.id + '.' + index,
            brief: 'Prove this fact independently.',
          },
          cards: index === 1 ? [...main] : [parent],
        })
        seats = [branch(1), branch(2)]
      } else seats = [{ lane: 'selective', cards: main, width: 0 }]
    } else if (tasks.length) {
      seats = tasks.map((task, i) => {
        const ids = new Set(task.sources)
        if (task.obligation) ids.add(task.obligation.split('.')[0])
        for (const c of main) if (ids.has(c.id) && c.obligation) ids.add(c.obligation.split('.')[0])
        return {
          task,
          width: 0,
          lane: 'specialist-' + (at + i + 1),
          cards: main.filter((c) => ids.has(c.id)),
        }
      })
      tasks = []
    } else {
      seats = lanes.slice(0, capacity).map((lane) => ({
        lane,
        cards: privateCards.get(lane)!,
        offer:
          strategy === 'selective' && !usedPair && capacity >= 4 && left.seconds >= pairSeconds,
        width: lane === 'director' ? Math.min(3, capacity - 1) : 0,
      }))
    }
    if (!seats.length) return stop('reserve')
    let protect = reserve(seats.map((a) => a.cards))
    if (protect + 330 > left.seconds && strategy === 'parallel' && seats.length > 1) {
      seats = seats.slice(0, 1)
      protect = reserve([seats[0].cards])
    }
    if (protect + 330 > left.seconds) return stop('reserve')
    const answers = await s.send(seats, left, protect)
    for (const [i, turn] of answers.entries()) {
      const seat = seats[i],
        { lane } = seat
      const id = 'w' + ++at
      owner.set(id, lane)
      const cards = privateCards.get(lane) ?? main
      const n = cards.length
      const cost = turn.usage.totalTokens
      const a = turn.response ? investigation.parse(JSON.parse(turn.response)) : null
      const base = { id, mode: 'challenge' as const, sources: seat.cards.map((c) => c.id), cost }
      if (!a) {
        cards.push({
          ...base,
          status: 'invalid',
          feedback:
            'Rejected before execution (' +
            s.issues.get(turn.turn) +
            '). Check field limits, empty unused fields, available actions, tactic restrictions and visible card IDs.',
        })
      } else if (a.action === 'stop') {
        record({ stop: lane, finding: a.finding })
        lanes = lanes.filter((x) => x !== lane)
        if (seat.task) cards.push({ ...base, status: 'challenge', finding: a.finding })
      } else if (a.action === 'delegate') {
        tasks = a.jobs
        record({ decision: { reason: a.finding, jobs: tasks } })
      } else if (a.action === 'program') {
        record({ executing: id, source: sha(a.program), lane })
        const tool = receipt.parse(s.program(a.program))
        assert(
          tool.source === sha(a.program) && !s.workers.has(tool.worker),
          'Invalid program receipt',
        )
        s.workers.add(tool.worker)
        record({ tool, id, lane })
        const observation = {
          status: tool.status,
          ...(tool.status === 'data' ? { data: tool.data } : {}),
        }
        cards.push({
          ...base,
          status: 'experiment',
          finding: a.finding,
          feedback: 'Unverified numerical observation ' + JSON.stringify(observation),
        })
      } else {
        const { proof, facts, finding } = a
        const win = await evaluate(
          t,
          cards,
          job(a, seat),
          id,
          JSON.stringify({ proof, facts, finding }),
          cost,
          s.names,
          s.check,
        )
        if (
          seat.offer &&
          a.action === 'decompose' &&
          a.obligation === '2' &&
          cards[n]?.status === 'conditional'
        )
          requested = cards[n]
        if (win) {
          record({ cards: cards.slice(n), lane })
          const contributors = win.contributors.map((c) => owner.get(c))
          assert(contributors.every(Boolean))
          return {
            id: t.id,
            reason: 'verified',
            ...win,
            cooperation: win.cooperation && new Set(contributors).size > 1,
          }
        }
      }
      if (cards.length > n) record({ cards: cards.slice(n), lane })
    }
  }
  return stop(strategy === 'director' ? 'director_stop' : 'solver_stop')
}
