import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import type { BudgetLedger } from '../forecast/ledger.ts'
import { proofBody } from '../proofs.ts'
import { lostDependency } from './challenge.ts'
import {
  drive,
  reconstruct,
  render,
  solo,
  type Plan,
  type Search,
  type IO,
  type Step,
} from './capability.ts'

export const handoffKey = 'handoff-01'
export const budget = { calls: 4, tokens: 260000, seconds: 7200 }
export const adaptiveKey = 'adaptive-01'
export const adaptiveBudget = { calls: 5, tokens: 325000, seconds: 7200 }
export type Assignment = Plan & {
  fact: string
  controls: string
  adaptive?: true
  helperStatement?: string
}
export const symbol = 'psCheckedFact'
export function prerequisite(p: Assignment) {
  return {
    ...p.target,
    statement: p.helperStatement ?? ': ' + p.fact,
    proposition: p.fact,
    statementHash: sha(p.fact),
  }
}
// A single independent declaration. The consumer receives only the checked
// statement, symbol and receipt. No proof or old continuation enters its prompt.
export function declaration(p: Assignment, proof: string) {
  return (
    'theorem ' +
    symbol +
    ' ' +
    prerequisite(p).statement +
    ' := by\n  ' +
    proofBody(proof, 'research').replaceAll('\n', '\n  ') +
    '\n'
  )
}
export function pairSource(p: Assignment, helper: string | undefined, proof: string) {
  const source = render(p.target, proof)
  if (helper === undefined) return source
  const at = source.indexOf('def PSGoal :')
  assert(at > 0)
  return source.slice(0, at) + declaration(p, helper) + source.slice(at)
}
export function dependency(
  proof: string,
  deleted: { ok: boolean; diagnostic?: string },
  term: boolean,
) {
  return (
    term &&
    proof.split(/[^\p{L}\p{M}\p{N}_'!?]/u).includes(symbol) &&
    lostDependency(symbol, deleted.ok, deleted.diagnostic ?? '')
  )
}
function phase(steps: Step[]) {
  const first = steps.findIndex((s) => s.check?.ok)
  return first < 0
    ? { helper: undefined, current: steps }
    : { helper: steps[first], current: steps.slice(first + 1) }
}

// Compare Lean's actual top-level tactic boundaries, including nested blocks.
// Counts alone could reward deleting an already elaborated argument.
export function earnedTurn(steps: Step[]) {
  const [first, second] = steps
  if (!first?.check || !second?.check || first.check.ok || second.check.ok) return false
  const a = first.feedback,
    b = second.feedback
  return !!(
    second.check.errors > 0 &&
    second.check.errors < first.check.errors &&
    a?.progress &&
    b?.progress &&
    a.prefix &&
    b.prefix &&
    a.prefix.length === a.progress.steps &&
    b.prefix.length === b.progress.steps &&
    a.prefix.every((digest, i) => digest === b.prefix![i]) &&
    b.progress.facts >= a.progress.facts &&
    b.progress.reduced >= a.progress.reduced
  )
}

const handoff: Search = {
  eligible(steps, a) {
    const { helper, current } = phase(steps)
    return (
      !!solo.eligible(steps, a) &&
      (!helper || a.thread !== helper.answer.thread) &&
      (!current.length || current[0].answer.thread === a.thread)
    )
  },
  next(plan, steps, left) {
    const p = plan as Assignment
    assert.deepEqual(p.caps, p.adaptive ? adaptiveBudget : budget)
    assert(p.controls && p.fact)
    const spent = steps.reduce((v, s) => v + (s.answer.usage?.totalTokens ?? 0), 0)
    if (steps.some((s) => !s.answer.usage)) return { stop: 'usage_unknown' }
    if (left < 0 || spent > p.caps.tokens) return { stop: 'overrun' }
    const last = steps.at(-1)
    if (last) {
      if (!handoff.eligible(steps.slice(0, -1), last.answer) || !last.check)
        return { stop: 'invalid_run' }
      if (
        last.check.ok &&
        (!last.replay?.ok ||
          last.replay.log !== last.check.log ||
          last.replay.worker === last.check.worker ||
          last.replay.source !== last.check.source)
      )
        return { stop: 'replay_failed' }
      if (
        !last.check.ok &&
        (!last.check.diagnostic ||
          last.check.log === 'Declaration exceeded the bounded checker limit')
      )
        return { stop: 'invalid_run' }
    }
    const { helper, current } = phase(steps)
    if (current.at(-1)?.check?.ok) return { stop: 'verified' }
    const adaptiveHelper = !!p.adaptive && !helper
    const limit = adaptiveHelper ? 3 : 2
    if (current.length >= limit || (adaptiveHelper && current.length === 2 && !earnedTurn(current)))
      return { stop: helper ? 'original_rejected' : 'helper_rejected' }
    // In the adaptive protocol retain two full consumer reservations until
    // transfer, plus checking, independent replay and dependency controls.
    const need = p.adaptive ? (!helper ? 6100 : current.length ? 3050 : 4700) : helper ? 3050 : 5000
    const calls = p.adaptive ? (!helper ? 3 : 2 - current.length) : helper ? 1 : 2
    if (left < need || p.caps.tokens - spent < 65000 * calls)
      return { stop: 'insufficient_reserve' }
    const task = helper ? p.target : prerequisite(p)
    const a = solo.next({ ...p, target: task }, current, left)
    if ('stop' in a) return a
    const parent = helper?.check?.source ?? null
    const context = helper
      ? [
          'A different writer proved the following theorem. It is already in scope in this file and passed two independent checks.',
          'theorem ' + symbol + ' ' + prerequisite(p).statement,
          'Verified source SHA-256: ' + parent,
          'Use this fact by its exact name in your argument. Do not declare it, shadow it, or include its proof. Supply all remaining steps for the full goal.',
        ]
      : adaptiveHelper
        ? [
            current.length === 2
              ? 'This is your final submission.'
              : 'Solve the complete lemma. A third submission is available only if the second rejection has fewer compiler errors and retains all working initial tactics verbatim. Preserve the checked prefix when revising.',
          ]
        : []
    return {
      ...a,
      prompt: [...context, a.prompt].join('\n'),
      reset: !current.length,
      need,
      parent,
      role: helper ? 'consumer' : 'helper',
      lastTry: current.length + 1 === limit,
    }
  },
  submission(plan, steps, proof) {
    const p = plan as Assignment,
      { helper } = phase(steps)
    if (!helper) {
      const task = prerequisite(p)
      return { task, code: render(task, proof) }
    }
    // The diagnostic-only progress probe gets the checked type as a binder.
    // Acceptance always requires the actual closed proof in the same file.
    const task = {
      ...p.target,
      statement: '(' + symbol + ' : ' + p.fact + ') ' + p.target.statement,
    }
    return { task, code: pairSource(p, helper.answer.proof!, proof) }
  },
}
export async function conduct(db: BudgetLedger, p: Assignment, io: IO) {
  assert.deepEqual(p.caps, p.adaptive ? adaptiveBudget : budget)
  const key = p.adaptive ? adaptiveKey : handoffKey
  assert(!db.events(key).length && p.fact && p.controls)
  return drive(db, p, io, key, undefined, handoff)
}
export function inspectHandoff(db: BudgetLedger, key = handoffKey) {
  const r = reconstruct(db, key, handoff)
  assert.equal(key, (r.plan as Assignment).adaptive ? adaptiveKey : handoffKey)
  return r
}
export function sourcesFor(r: ReturnType<typeof inspectHandoff>) {
  const p = r.plan as Assignment
  return r.steps.map((s, i) =>
    s.check ? handoff.submission(p, r.steps.slice(0, i), s.answer.proof!).code : null,
  )
}
