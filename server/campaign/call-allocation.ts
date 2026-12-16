// Prospective extension rule. No model access and no authority to change a
// sealed allowance. Only the initial wave decisions can be tested on archives.
import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { direct, type Target } from './assembly.ts'
import type { Checked, Query } from './ladder-lean.ts'
import { limits } from './ladder-targets.ts'
import type { BudgetLedger } from '../forecast/ledger.ts'

export type Observation = {
  role: string
  tokens: number | null
  source?: string
  errors?: number
  confirmed?: boolean
}
type Inputs = {
  arm: 'solo' | 'independent' | 'cooperative'
  history: readonly Observation[]
  state: 'verified' | 'checked' | 'fault'
  elapsedMs: number
}
export const extensionLimits = { ...limits, calls: 2 * limits.calls }
export function errorCount(log: string) {
  const start = 'does not compile\n'
  if (!log.startsWith(start) || Array.from(log.slice(start.length)).length >= 6000) return
  const n = log.match(/^OMASubmission_\d+\.lean:\d+:\d+: error:/gm)?.length
  if (n && n === log.match(/error:/g)?.length) return n
}
export function allocate({ arm, history, state, elapsedMs }: Inputs) {
  const stop = (reason: string) => ({ roles: [] as string[], reason, reservedTokens: 0 })
  if (
    state === 'fault' ||
    !Number.isSafeInteger(elapsedMs) ||
    elapsedMs < 0 ||
    history.some((x) => !Number.isSafeInteger(x.tokens) || !x.tokens || x.tokens < 0)
  )
    return stop('integrity')
  const left = extensionLimits.tokens - history.reduce((n, x) => n + x.tokens!, 0)
  const seconds = extensionLimits.seconds - elapsedMs / 1000
  if (left < 0 || seconds < 0 || history.length > extensionLimits.calls) return stop('overrun')
  if (state === 'verified') return stop('verified')
  if (history.length < limits.calls) return stop('baseline')
  if (history.length === extensionLimits.calls) return stop('cap')
  if (seconds < 3000) return stop('reserve')
  const candidates =
    arm === 'independent' ? ['left', 'right'] : arm === 'solo' ? ['solo'] : ['planner']
  const ranked = candidates
    .flatMap((role) => {
      const own = history.filter((x) => x.role === role)
      const last = own.at(-1)
      if (!last?.source || !Number.isSafeInteger(last.errors) || !last.errors || last.errors < 1)
        return []
      const earlier = own.slice(0, -1)
      if (earlier.some((x) => x.source === last.source)) return []
      const best = Math.min(...earlier.flatMap((x) => (x.errors ? [x.errors] : [])))
      const gain = Number.isFinite(best) && best > last.errors
      // A new, twice-checked fact can justify one more integration turn. Do
      // not repeatedly award the same progress or recycle invalid helper calls.
      const transfer =
        role === 'planner' && history.length === limits.calls && history.some((x) => x.confirmed)
      if (!gain && !transfer) return []
      return [
        {
          role,
          priorBest: Number.isFinite(best) ? best : null,
          errors: last.errors,
          confirmedHelper: transfer,
          weight: gain ? (best - last.errors) / best : 0,
          reserve: Math.max(65000, last.tokens!),
        },
      ]
    })
    .sort((a, b) => b.weight - a.weight || a.reserve - b.reserve)
  if (!ranked.length) return stop('stalled')
  const roles: string[] = []
  let perCall = 0
  for (const x of ranked) {
    const next = Math.max(perCall, x.reserve)
    if (
      history.length + roles.length + 1 > extensionLimits.calls ||
      (roles.length + 1) * next > left
    )
      continue
    roles.push(x.role)
    perCall = next
  }
  if (!roles.length) return stop('reserve')
  return {
    roles: roles.sort(),
    reservedTokens: roles.length * perCall,
    reason: 'extend',
    evidence: ranked.filter((x) => roles.includes(x.role)),
  }
}

type Rows = ReturnType<BudgetLedger['events']>
// Read only the prefix of one assignment. Never infer the result of a
// proposed call. Pair full submissions by exact digest, even on parallel waves.
export function assess(
  rows: Rows,
  run: string,
  target: Target,
  now: number,
  state: Inputs['state'],
) {
  const local = rows.filter((e) => (e.kind === 'reserve' ? e.request.run : e.run) === run)
  const first = local[0]
  assert(first?.kind === 'decision' && first.detail.begin === run)
  const arm = run.slice(target.id.length + 1)
  assert(
    run === target.id + '/' + arm &&
      (arm === 'independent' || arm === 'solo' || arm === 'cooperative'),
  )
  const history: Observation[] = []
  let pending: Extract<Rows[number], { kind: 'reserve' }> | undefined
  let wave: Observation[] = []
  let previous: Checked | undefined
  const matched = new Set<Observation>()
  for (const e of local) {
    if (e.kind === 'reserve') {
      assert(!pending)
      pending = e
      continue
    }
    if (e.kind === 'settle') {
      assert(pending?.digest === e.ticket)
      const jobs = pending.request.context.jobs as { session: string }[]
      assert.equal(jobs.length, e.charges.length)
      wave = e.charges.map(({ tokens, evidence }, i) => {
        const role = jobs[i].session.slice(run.length + 1)
        const a = evidence?.answer as { proof?: string; issue?: string; fault?: string }
        const item: Observation = { role, tokens }
        if (a.fault) state = 'fault'
        if (!a.issue && a.proof && !role.startsWith('lemma')) {
          try {
            item.source = sha(direct(target, a.proof))
          } catch {
            /* rejected by the submission filter */
          }
        }
        return item
      })
      if (e.halt) state = 'fault'
      history.push(...wave)
      pending = undefined
      previous = undefined
      continue
    }
    if (e.detail.duplicate) {
      const repeat = wave.find((x) => x.role === e.detail.role)
      if (repeat) matched.add(repeat)
    }
    if (e.detail.fault) state = 'fault'
    if (!e.detail.check || !e.detail.data) continue
    const q = e.detail.check as Query
    const v = e.detail.data as Checked
    if (q.kind === 'full' && !e.detail.fresh && !v.ok && !v.probe) {
      const item = wave.find((x) => x.source === v.source && !matched.has(x))
      if (item) {
        matched.add(item)
        item.errors = errorCount(v.log)
      }
    }
    if (
      q.kind === 'helper' &&
      e.detail.fresh &&
      v.ok &&
      previous?.ok &&
      previous.source === v.source &&
      previous.worker !== v.worker
    ) {
      const n = q.code.match(/#print axioms psFact([12])\n$/)?.[1]
      const item = wave.find((x) => x.role === 'lemma' + (Number(n) - 1))
      if (item) item.confirmed = true
    }
    previous = v
  }
  if (pending) state = 'fault'
  const decision = allocate({ arm, elapsedMs: now - first.time, state, history })
  return { run, afterCalls: history.length, ...decision }
}

export function shadowAllocation(rows: Rows) {
  const first = rows[0],
    end = rows.at(-1)
  assert(first?.kind === 'decision' && end?.kind === 'decision' && end.detail.stop)
  const targets = (first.detail.plan as { targets: Target[] }).targets
  const decisions = rows.flatMap((row, i) => {
    if (row.kind !== 'decision' || !row.detail.begin) return []
    const target = targets.find((t) => row.run.startsWith(t.id + '/'))
    assert(target)
    const j = rows.findIndex(
      (e, n) => n > i && e.kind === 'decision' && e.run === row.run && !!e.detail.result,
    )
    const done = rows[j]
    const result =
      done?.kind === 'decision' ? (done.detail.result as { solved: boolean }) : undefined
    return [
      assess(
        rows.slice(i, j < 0 ? rows.length : j + 1),
        row.run,
        target,
        done?.time ?? end.time,
        !result ? 'fault' : result.solved ? 'verified' : 'checked',
      ),
    ]
  })
  return { ledger: end.digest, mode: 'shadow', calls: 0, limits: extensionLimits, decisions }
}
