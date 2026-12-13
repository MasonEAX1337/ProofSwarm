// Offline sensitivity only. Every prefix uses the original order, and spending
// includes the shared probe even when it returned no usable tactic.
import assert from 'node:assert/strict'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { add, cost, type Charge } from './budget-study.ts'
import { policies, solved, type Row, type Policy } from './escalation-evidence.ts'
import type { audit } from './escalation.ts'

type Spend = { tokens: number; activeMs: number }
type Step = Record<Policy, Spend>
export function prefixes(rows: Row[], steps: Step[]) {
  assert.equal(steps.length, rows.length)
  const compare = (unit: keyof Spend) => {
    const limit = Math.min(...policies.map((k) => steps.reduce((sum, s) => sum + s[k][unit], 0)))
    function take(p: Policy) {
      let spent = 0,
        reached = 0,
        verified = 0
      for (const [i, s] of steps.entries()) {
        const next = s[p][unit]
        assert(Number.isSafeInteger(next) && next >= 0)
        if (spent + next > limit) break
        spent += next
        reached++
        if (solved(rows[i], p)) verified++
      }
      return { spent, offered: rows.length, reached, solved: verified }
    }
    return { limit, stay: take('stay'), relay: take('relay'), escalate: take('escalate') }
  }
  return { tokens: compare('tokens'), activeMs: compare('activeMs') }
}

export function costReview(
  report: Awaited<ReturnType<typeof audit>>,
  events: ReturnType<BudgetLedger['events']>,
) {
  assert.equal(events.at(-1)?.digest, report.tip)
  const blank = () => ({ stay: cost(), relay: cost(), escalate: cost() })
  const totals = blank(),
    steps = report.rows.map(blank)
  for (const [i, e] of events.entries()) {
    if (e.kind !== 'settle') continue
    const reservation = events[i - 1]
    assert(reservation.kind === 'reserve' && reservation.digest === e.ticket)
    const { index, slots } = reservation.request.context
    assert(typeof index === 'number' && Array.isArray(slots) && report.rows[index].target === e.run)
    for (const [j, bill] of (e.charges as Charge[]).entries()) {
      const { role, effort } = slots[j]
      for (const k of policies) {
        if (role !== 'probe' && k !== (effort === 'xhigh' ? 'escalate' : role)) continue
        add(steps[index][k], bill.evidence)
        add(totals[k], bill.evidence)
      }
    }
  }
  assert.deepEqual(totals, report.costs)
  return { tip: report.tip, prefixes: prefixes(report.rows, steps) }
}
