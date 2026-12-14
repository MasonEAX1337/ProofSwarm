import assert from 'node:assert/strict'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { sha } from '../../verifier/official/pins.ts'
import { candidate, declarationTimeout, type LimitRecord } from './verify.ts'
import { hash, type Task } from './panel.ts'
import type { Charge } from './budget-study.ts'
import { protocol } from './difficulty-study.ts'

const root = protocol.campaign + '-coordinator'
type Events = ReturnType<BudgetLedger['events']>
type Evidence = {
  target: string
  source: string
  tip: string
  start: number
  end: number
  outputHash: string
  code: number
  bytes: number
  error: string
  raw?: string
}
export type Recovery = { anchor: ReturnType<typeof boundary>; seal: string }

// Seal the entire prefix, including insertion order between campaigns. No
// unsettled ticket or unfinished conversation can cross this boundary.
export function boundary(
  db: BudgetLedger,
  tasks: Task[],
  checks: [Evidence, Evidence],
  n?: number,
  quarantine = false,
) {
  const rows = db.db.prepare('SELECT campaign,hash FROM events ORDER BY seq LIMIT ?').all(n ?? -1)
  assert(rows.length && (!n || rows.length === n))
  const counts: Record<string, number> = {}
  for (const row of rows) {
    const k = String(row.campaign)
    assert(k === root || k.startsWith(root + '-'))
    counts[k] = (counts[k] ?? 0) + 1
  }
  const pending = new Set<number>()
  const timeline = db.events(root).slice(0, counts[root])
  assert(timeline.length === counts[root])
  for (const e of timeline) {
    assert(
      e.kind === 'decision' &&
        (['start', 'admit', 'settled'].includes(e.run) || (quarantine && e.run === 'resume')),
    )
    if (e.run === 'admit') pending.add(Number(e.detail.index))
    if (e.run === 'settled') assert(pending.delete(Number(e.detail.index)))
  }
  assert(pending.size > 0 && pending.size <= 3)
  let matched: string | undefined,
    record: LimitRecord | undefined,
    last = timeline.at(-1)!.time
  const unavailable: number[] = []
  for (const index of pending) {
    const key = root + '-' + index
    const history = db.events(key).slice(0, counts[key])
    assert(history.length === counts[key] && history.length >= 2)
    last = Math.max(last, history.at(-1)!.time)
    if (quarantine && history.length === 2) {
      const [a, b] = history
      assert(
        a.kind === 'reserve' &&
          a.request.context.step === 'probe' &&
          a.request.context.index === index,
      )
      assert(
        b.kind === 'settle' &&
          b.ticket === a.digest &&
          !b.halt &&
          b.run === tasks[index].statementHash &&
          b.charges.length === 1,
      )
      const e = (b.charges[0] as Charge).evidence
      assert(!e.fault && e.checks.length === 1 && !e.checks[0].ok)
      unavailable.push(index)
      continue
    }
    assert(history.length >= 4)
    const a = history[2],
      b = history[3]
    assert(
      a.kind === 'reserve' &&
        a.request.context.step === 'repair' &&
        a.request.context.index === index,
    )
    assert(
      b.kind === 'settle' &&
        b.run === tasks[index].statementHash &&
        b.ticket === a.digest &&
        !b.halt &&
        b.charges.length === 1,
    )
    const e = (b.charges[0] as Charge).evidence
    if (e.fault) {
      assert(
        !matched &&
          history.length === 4 &&
          e.fault === 'checker' &&
          e.proof &&
          !e.checks.length &&
          !e.declarationLimit,
      )
      const code = candidate(tasks[index], { kind: 'direct', proof: e.proof })
      const [first, second] = checks
      assert(first.start >= b.time && second.start >= first.end)
      assert(
        second.raw &&
          sha(second.raw) === second.outputHash &&
          first.outputHash === second.outputHash,
      )
      for (const check of checks) {
        assert(check.target === b.run && check.source === sha(code) && check.tip === b.digest)
        assert(
          check.code === 1 &&
            check.error === 'Checker resource fault' &&
            check.bytes === Buffer.byteLength(second.raw),
        )
        assert(
          Number.isSafeInteger(check.start) &&
            Number.isSafeInteger(check.end) &&
            check.end > check.start &&
            check.end - check.start <= protocol.checkerMs,
        )
      }
      record = declarationTimeout(code, { code: second.code, out: second.raw })
      assert(record)
      matched = b.digest
    } else {
      // Only a fresh control or paired review may remain. Retaining a
      // conversation across a process boundary would be a different policy.
      assert(!quarantine && (history.length === 5 || history.length === 8))
      const mark = history.at(-1)!
      assert(mark.kind === 'decision' && mark.run === 'screen')
      for (const event of history)
        if (event.kind === 'settle')
          assert(!event.halt && event.charges.every((c) => c.tokens && !c.evidence?.fault))
    }
  }
  assert(matched && record && checks[0].start >= last)
  if (quarantine) assert(unavailable.length === 2)
  return {
    ...(quarantine ? { unavailable } : {}),
    count: rows.length,
    order: hash(rows),
    counts,
    last,
    matched,
    record,
    evidence: hash(checks),
    earliest: checks[1].end,
    diagnosticMs: checks.reduce((n, c) => n + c.end - c.start, 0),
  }
}
export function readCharges(
  event: Extract<Events[number], { kind: 'settle' }>,
  recovery?: Recovery,
): Charge[] {
  if (!recovery || event.digest !== recovery.anchor.matched) return event.charges as Charge[]
  const [charge] = event.charges as Charge[]
  const { fault, ...evidence } = charge.evidence
  assert(fault === 'checker' && event.charges.length === 1 && !evidence.checks.length)
  return [
    { tokens: charge.tokens, evidence: { ...evidence, declarationLimit: recovery.anchor.record } },
  ]
}
