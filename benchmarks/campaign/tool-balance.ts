// Separate one-use continuation. Only the first solo assignment carries a
// checkpoint. The original study is read-only, including the interrupted row.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { read, root } from '../../server/campaign/store.ts'
import { memoryReceipt, deadlineReceipt } from '../../server/mathlib.ts'
import { audit, report, type Plan, type Card } from '../../server/campaign/director.ts'
import { evaluate } from '../../server/campaign/director-verify.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import type { Turn } from '../minif2f/threads.ts'
import { limits, order, comparison } from './tool-panel.ts'
import { inventoryNames } from './solo-first.ts'

const seal = 'fb34ff0482a12946466b5eeb566f6ecc0da5fb436f861a70eaa5902289a3b394'
const heads = [
  '0016584d3f48d6a2ec8ba8b8da220e55062190dd963d5babe8ef96417a5167f1',
  '19f510c22e098801872168673bfa8f18b762612e03f1e9b1558f06db77defb60',
  'b6f7a2fcd2aeb2ca5a76d175ee2b783885b6e27d227f92f7194202786067cdd4',
  '68f8fddbac5d3947dc8299d13a50d81856551c479b64d8efd1b69fd384a7ebc8',
]
export const continuation = order.slice(3).map((r) => ({ ...r, key: r.key + '-balance' }))
export const afterTimeout = order.slice(3).map((r) => ({ ...r, key: r.key + '-deadline' }))
const timeoutHead = 'c485e94e090ab256583194e8fe1a270fb0b11a1b9ac7483272b26b59efec8254'
const timeoutSeal = '232eeadeb32c794c8479a46a54c0533e5e6f3f72e3ad8186c957e88bc9595d5c'
type Score = ReturnType<typeof report>
type Cost = Pick<
  Score,
  | 'calls'
  | 'tokens'
  | 'elapsedMs'
  | 'unknown'
  | 'pending'
  | 'cached'
  | 'reasoning'
  | 'verifierMs'
  | 'tools'
>
type Debit = Cost & { secondsCharged?: number }
const debit = (r: Debit) => r.secondsCharged ?? Math.ceil(r.elapsedMs / 1000)
export function remaining(r: Debit) {
  assert(!r.pending && !r.unknown && r.tokens !== null)
  const left = {
    calls: limits.calls - r.calls,
    tokens: limits.tokens - r.tokens,
    seconds: limits.seconds - debit(r),
  }
  assert(Object.values(left).every((n) => Number.isSafeInteger(n) && n > 0))
  return left
}
export function combine(first: Debit, last: Cost) {
  const caps = remaining(first)
  assert(!last.pending && !last.unknown && last.tokens !== null && first.tokens !== null)
  assert(
    last.calls <= caps.calls && last.tokens <= caps.tokens && last.elapsedMs <= 1000 * caps.seconds,
  )
  const tools = { executed: 0, data: 0, empty: 0, failed: 0, format: 0, limit: 0, elapsedMs: 0 }
  for (const k of Object.keys(tools) as (keyof typeof tools)[])
    tools[k] = (first.tools?.[k] ?? 0) + (last.tools?.[k] ?? 0)
  return {
    pending: 0,
    unknown: 0,
    secondsCharged: debit(first) + debit(last),
    calls: first.calls + last.calls,
    tokens: first.tokens + last.tokens,
    cached: first.cached + last.cached,
    reasoning: first.reasoning + last.reasoning,
    elapsedMs: first.elapsedMs + last.elapsedMs,
    verifierMs: first.verifierMs + last.verifierMs,
    tools,
  }
}
function authenticated(db: BudgetLedger) {
  const rows = order.map(({ key }) => db.events(key))
  assert.deepEqual(
    rows.map((r) => r.at(-1)?.digest),
    [...heads, ...Array(5).fill(undefined)],
    'Unexpected parent history',
  )
  return rows
}
function timeoutRows(db: BudgetLedger) {
  const rows = continuation.map((r) => db.events(r.key))
  assert.deepEqual(
    rows.map((r) => r.at(-1)?.digest),
    [timeoutHead, ...Array(5).fill(undefined)],
  )
  return rows[0]
}
export function finalComparison(db: BudgetLedger, results: Score[], timeout = false) {
  authenticated(db)
  assert.equal(results.length, continuation.length)
  const old = order.slice(0, 4).map((r) => report(db, r.key))
  if (timeout) timeoutRows(db)
  const previous = timeout ? combine(old[3], report(db, continuation[0].key)) : old[3]
  const rest = results.map((r, i) => {
    assert.equal(r.key, (timeout ? afterTimeout : continuation)[i].key)
    const scored = { ...r, key: order[i + 3].key }
    return i === 0 ? { ...scored, ...combine(previous, r) } : scored
  })
  return comparison([...old.slice(0, 3), ...rest])
}

export async function parent(db: BudgetLedger, timeout = false) {
  const rows = authenticated(db)
  const original = read(join(root, 'tool-match-01', 'live', 'manifest.json'))
  assert.equal(hash(original), seal)
  const names = inventoryNames()
  assert.equal(hash(names), original.scope.index)
  for (const p of original.plans.slice(0, 3)) await audit(db, p, undefined, names)
  const solo = rows[3]
  const p: Plan = original.plans[3]
  const before = report(db, p.key)
  assert(before.fault === 'verifier_unavailable' && !before.closed && before.results.length === 0)
  const caps = remaining(before)
  assert.deepEqual(caps, { calls: 4, tokens: 427167, seconds: 6603 })
  const failed = solo.at(-2)!,
    start = solo.at(-3)!,
    settled = solo.at(-4)!
  assert(
    failed.kind === 'decision' &&
      failed.detail.fault === 'verifier_unavailable' &&
      !failed.detail.fresh,
  )
  assert(start.kind === 'decision' && settled.kind === 'settle' && settled.charges.length === 1)
  const turn = settled.charges[0].evidence!.turn as Turn
  const reply = JSON.parse(turn.response)
  assert(reply.action === 'lemma' && reply.obligation === 'w3.1')
  const cards: Card[] = solo.flatMap((r) =>
    r.kind === 'decision' && r.detail.cards ? (r.detail.cards as Card[]) : [],
  )
  assert.deepEqual(
    cards.map((c) => c.status),
    ['experiment', 'experiment', 'conditional'],
  )
  // The archived worker fault has no verdict. Bind the sole container's
  // entire lifecycle to the exact interval and verify the submitted helper.
  const raw = readFileSync(join(root, 'checks', 'tool-match', 'worker-events.txt'), 'utf8')
  assert.equal(sha(raw), '8b3c4a35052c9e1d8f4205c407d693aeb38439559a871c80b7f0e246548f7828')
  const lines = raw.trim().split('\n')
  assert(
    lines.every(
      (l) => Number(l.slice(0, 13)) >= start.time && Number(l.slice(0, 13)) <= failed.time,
    ),
  )
  const name = lines[0].split(' ')[2]
  const receipt = memoryReceipt(name, lines.slice(3, 5).join('\n'), start.time, failed.time)
  assert(receipt)
  await evaluate(
    p.cases[0].target,
    cards,
    {
      mode: 'lemma',
      sources: cards.map((c) => c.id),
      obligation: reply.obligation,
      brief: 'Self-directed',
    },
    'w4',
    JSON.stringify({ proof: reply.proof, facts: reply.facts, finding: reply.finding }),
    turn.usage.totalTokens,
    names,
    async (q) => {
      assert.deepEqual(q, failed.detail.check)
      assert.equal(sha(q.code), start.detail.verifying)
      return {
        ok: false,
        source: sha(q.code),
        worker: name,
        log: 'Helper exceeded the isolated 4 GiB memory limit. No proof verdict is available.',
        memory: { ...receipt, start: start.time, end: failed.time, status: 137, verdict: null },
      }
    },
  )
  assert.equal(cards[3].status, 'memory')
  const anchor = { seal, heads, worker: sha(raw) }
  const omitted = rows.flat().map((r) => r.digest)
  if (!timeout) return { original, cards, caps, anchor, omitted, timeout }
  const follow = read(join(root, 'tool-match-01-balance', 'live', 'manifest.json'))
  assert.equal(hash(follow), timeoutSeal)
  assert.deepEqual(follow.scope.parent, anchor)
  assert.deepEqual(follow.plans[0].cases, [{ target: p.cases[0].target, cards }])
  const history = timeoutRows(db)
  const prior = report(db, continuation[0].key)
  assert(!prior.closed && prior.fault === 'verifier_unavailable' && !prior.results.length)
  const left = remaining(combine(before, prior))
  assert.deepEqual(left, { calls: 3, tokens: 408614, seconds: 6127 })
  const dead = history.at(-2)!,
    begin = history.at(-3)!,
    paid = history.at(-4)!
  assert(
    dead.kind === 'decision' && dead.detail.fault === 'verifier_unavailable' && !dead.detail.fresh,
  )
  assert(begin.kind === 'decision' && paid.kind === 'settle' && paid.charges.length === 1)
  const action = paid.charges[0].evidence!.turn as Turn
  const attempt = JSON.parse(action.response)
  assert(attempt.action === 'lemma' && attempt.obligation === 'w3.1')
  const trace = readFileSync(
    join(root, 'checks', 'tool-match', 'balance', 'worker-events.txt'),
    'utf8',
  )
  assert.equal(sha(trace), '8b3554c56b413626e1575a06178ee14adacb1732084843ff6e60d9dc41a73782')
  const log = trace.trim().split('\n')
  const worker = log[0].split(' ')[2]
  const deadline = deadlineReceipt(
    worker,
    log.slice(2, 5).join('\n'),
    begin.time,
    dead.time,
    360000,
  )
  assert(deadline)
  await evaluate(
    p.cases[0].target,
    cards,
    {
      mode: 'lemma',
      sources: cards.map((c) => c.id),
      obligation: attempt.obligation,
      brief: 'Self-directed',
    },
    'w5',
    JSON.stringify({ proof: attempt.proof, facts: attempt.facts, finding: attempt.finding }),
    action.usage.totalTokens,
    names,
    async (q) => {
      assert.deepEqual(q, dead.detail.check)
      assert.equal(sha(q.code), begin.detail.verifying)
      return {
        ok: false,
        source: sha(q.code),
        worker,
        log: 'Lean reached the six-minute verification deadline. No proof verdict is available.',
        deadline,
      }
    },
  )
  assert.equal(cards[4].status, 'timeout')
  return {
    original,
    cards,
    caps: left,
    anchor: { ...anchor, timeoutHead, timeoutSeal, trace: sha(trace) },
    omitted: [...omitted, ...history.map((r) => r.digest)],
    timeout,
  }
}
export function continuePlans(plans: Plan[], prior: Awaited<ReturnType<typeof parent>>) {
  assert.equal(plans.length, 9)
  return plans.slice(3).map((p, i) => {
    const old: Plan = prior.original.plans[i + 3]
    assert.equal(p.key, old.key)
    assert.equal(p.tools, old.tools)
    assert.deepEqual(p.cases, old.cases)
    assert.deepEqual(p.total, old.total)
    assert.deepEqual(p.limits, old.limits)
    const caps = i === 0 ? prior.caps : p.limits
    return {
      ...p,
      key: (prior.timeout ? afterTimeout : continuation)[i].key,
      cases: [{ target: p.cases[0].target, cards: i === 0 ? prior.cards : [] }],
      limits: caps,
      total: caps,
    }
  })
}
