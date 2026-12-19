// Prospective extension rule. No model access and no authority to change a
// sealed allowance. Only the initial wave decisions can be tested on archives.
import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { direct, type Target } from './assembly.ts'
import type { Checked, Query } from './ladder-lean.ts'
import { measuredSites } from './ladder-recovery.ts'
export { errorCount } from './ladder-recovery.ts'
import { soloFirst, repairReserve } from './solo-first.ts'
import { erdos, reserveSeconds } from './erdos358.ts'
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
  extended?: boolean
  pendingIntegration?: boolean
  repairs?: boolean
}
export const extensionLimits = { ...limits, calls: 2 * limits.calls }
export function allocate({
  arm,
  history,
  state,
  elapsedMs,
  extended,
  pendingIntegration,
  repairs,
}: Inputs) {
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
      // A deferred split may use call six for the first checked prerequisite.
      // In that case the most recent direct submission predates the planning turn.
      const pending =
        role === 'planner' &&
        pendingIntegration &&
        history.length === limits.calls &&
        history.some((x) => x.confirmed)
      const last = own.at(pending ? -2 : -1)
      if (!last?.source || !Number.isSafeInteger(last.errors) || !last.errors || last.errors < 1)
        return []
      const earlier = own.slice(0, pending ? -2 : -1)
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
      (extended &&
        seconds <
          (repairs
            ? repairReserve(roles.length + 1)
            : reserveSeconds('direct', roles.length + 1))) ||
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
  extended = false,
  debit?: { tokens: number; seconds: number },
) {
  const local = rows.filter((e) => (e.kind === 'reserve' ? e.request.run : e.run) === run)
  const first = local[0]
  assert(first?.kind === 'decision' && first.detail.begin === run)
  const arm = run.slice(target.id.length + 1)
  assert(
    run === target.id + '/' + arm &&
      (arm === 'independent' || arm === 'solo' || arm === 'cooperative'),
  )
  // The interrupted solo call consumed budget but produced no usable feedback.
  const history: Observation[] = debit ? [{ role: 'solo', tokens: debit.tokens }] : []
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
    if (q.kind === 'full' && !e.detail.fresh && !v.ok && (!v.probe || v.probe.sites)) {
      const item = wave.find((x) => x.source === v.source && !matched.has(x))
      if (item) {
        matched.add(item)
        item.errors = measuredSites(v, extended)?.length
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
  const split = local.findLastIndex((e) => e.kind === 'decision' && !!e.detail.split)
  const key =
    rows[0]?.kind === 'decision' ? (rows[0].detail.plan as { study?: string })?.study : undefined
  const repairs =
    key === soloFirst.key ||
    key === 'final-evaluation-01' ||
    key === 'final-completion-01' ||
    key === 'final-balance-01'
  const pendingIntegration =
    split >= 0 &&
    repairs &&
    !local
      .slice(split + 1)
      .some(
        (e) =>
          e.kind === 'reserve' &&
          (e.request.context.jobs as { session: string }[]).some((j) =>
            j.session.endsWith('/planner'),
          ),
      )
  const decision = allocate({
    arm,
    elapsedMs: now - first.time + (debit?.seconds ?? 0) * 1000,
    state,
    history,
    extended,
    pendingIntegration,
    repairs,
  })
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

// Use the identical prefix as the six-call policy. An interrupted wave is
// charged, never imputed as an observed mathematical failure.
export function compareCheckpoint(rows: Rows) {
  const first = rows[0],
    end = rows.at(-1)
  assert(
    first?.kind === 'decision' &&
      [erdos.key, soloFirst.key].some(
        (key) => key === (first.detail.plan as { study: string }).study,
      ) &&
      end?.kind === 'decision' &&
      end.detail.stop,
  )
  return rows.flatMap((row, i) => {
    if (row.kind !== 'decision' || !row.detail.begin) return []
    const run = row.run
    const result = rows.findIndex(
      (e, n) => n > i && e.kind === 'decision' && e.run === run && e.detail.result,
    )
    const events = rows.slice(i, result < 0 ? rows.length : result + 1)
    const checkpoint = events.findIndex(
      (e) => e.kind === 'decision' && e.detail.checkpoint === limits.calls,
    )
    function tally(prefix: Rows, atCheckpoint: boolean) {
      const last = prefix.at(-1)!
      const outcome =
        last.kind === 'decision'
          ? (last.detail.result as { solved: boolean; reason: string } | undefined)
          : undefined
      const charges = prefix.flatMap((e) => (e.kind === 'settle' ? e.charges : []))
      const calls = prefix.reduce((n, e) => n + (e.kind === 'reserve' ? e.request.width : 0), 0)
      const tokens =
        charges.length === calls && charges.every((c) => c.tokens !== null)
          ? charges.reduce((n, c) => n + c.tokens!, 0)
          : null
      return {
        calls,
        tokens,
        elapsedMs: last.time - row.time,
        solved: atCheckpoint ? false : (outcome?.solved ?? null),
        reason: atCheckpoint ? 'checkpoint' : (outcome?.reason ?? 'interrupted'),
      }
    }
    const final = tally(events, false)
    const six = checkpoint < 0 ? final : tally(events.slice(0, checkpoint + 1), true)
    assert(six.calls <= limits.calls)
    const choices = events.flatMap((e) =>
      e.kind === 'decision' && e.detail.route
        ? [{ afterCalls: e.detail.afterCalls, action: e.detail.route }]
        : [],
    )
    const edits = events.flatMap((e) =>
      e.kind === 'decision' && e.detail.repair ? [e.detail.repair as { candidate: string }] : [],
    )
    const settled = rows[result]
    const outcome =
      settled?.kind === 'decision'
        ? (settled.detail.result as { winner: string | null; helpers: number; assembly: boolean })
        : undefined
    const decisions = events.flatMap((e) =>
      e.kind === 'decision' && e.detail.allocation ? [e.detail.allocation] : [],
    )
    return [
      {
        run,
        six,
        final,
        extraCalls: final.calls - six.calls,
        extraTokens:
          final.tokens === null || six.tokens === null ? null : final.tokens - six.tokens,
        extraMs: final.elapsedMs - six.elapsedMs,
        decisions,
        ...((first.detail.plan as { study: string }).study === soloFirst.key
          ? {
              routing: {
                choices,
                proposedRepairs: edits.length,
                wonByRepair: outcome
                  ? edits.some((edit) => edit.candidate === outcome.winner)
                  : null,
                checkedHelpers: outcome?.helpers ?? null,
                assembled: outcome?.assembly ?? null,
              },
            }
          : {}),
      },
    ]
  })
}
