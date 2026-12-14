// One narrowly defined interruption. The journal stays immutable. Both original
// calls are charged. This resolution cannot accept a proof or authorize a repair.
import assert from 'node:assert/strict'
import { z } from 'zod'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { sha } from '../../verifier/official/pins.ts'
import { hash, type Task } from './panel.ts'
import { boundedInspection, candidate } from './verify.ts'
import type { Charge } from './budget-study.ts'
import { rules } from './third-evidence.ts'

const record = z
  .object({
    tip: z.string(),
    source: z.string(),
    slot: z.int(),
    run: z.int(),
    started: z.int(),
    ended: z.int(),
    limit: z
      .object({ stream: z.literal('stdout'), bytes: z.literal(1048576) })
      .strict()
      .optional(),
    result: z
      .object({ code: z.literal(1), out: z.string().max(2 ** 20) })
      .strict()
      .optional(),
  })
  .strict()
export type Amendment = { entries: number; records: unknown[]; seal: string }
type Events = ReturnType<BudgetLedger['events']>
export function resolveLimit(tasks: Task[], events: Events, panel: string, amendment: Amendment) {
  const { entries, records, seal } = amendment
  assert(Number.isSafeInteger(entries) && entries >= 3 && entries <= events.length)
  assert(/^[a-f0-9]{64}$/.test(seal) && records.length === 4)
  const a = events[entries - 2],
    b = events[entries - 1]
  assert(
    a.kind === 'reserve' &&
      b.kind === 'settle' &&
      !b.halt &&
      a.digest === b.ticket &&
      b.charges.length === 2,
  )
  const { index, step, slots } = a.request.context
  assert(
    typeof index === 'number' &&
      Number.isSafeInteger(index) &&
      index >= 0 &&
      index < rules.checkpoint &&
      step === 0,
  )
  assert(
    Array.isArray(slots) &&
      slots.length === 2 &&
      slots[0].format === 'attempt' &&
      slots[1].format === 'original',
  )
  const t = tasks[index]
  assert(t.statementHash === b.run && a.request.run === b.run)
  const charges = structuredClone(b.charges) as Charge[]
  const [probe, other] = charges.map((c) => c.evidence)
  assert(
    probe.fault === 'checker' &&
      probe.checkMs > 0 &&
      probe.checkMs < 120000 &&
      !other.fault &&
      other.checkMs === 0,
  )
  let previous = b.time,
    diagnosticMs = 0
  for (const [slot, e] of [probe, other].entries()) {
    assert(
      e.proof &&
        e.turn &&
        e.usage &&
        !e.issue &&
        !e.expired &&
        !e.memory &&
        !e.outputLimit &&
        !e.checks.length,
    )
    const code = candidate(t, { kind: 'direct', proof: e.proof }),
      source = sha(code)
    const pair = records.slice(2 * slot, 2 * slot + 2).map((r) => record.parse(r))
    for (const [j, r] of pair.entries()) {
      assert(r.tip === b.digest && r.source === source && r.slot === slot && r.run === j + 1)
      assert(r.started >= previous && r.ended > r.started && r.ended - r.started <= 120000)
      previous = r.ended
      diagnosticMs += r.ended - r.started
    }
    const [one, two] = pair
    if (slot === 0) {
      assert(one.limit && two.limit && !one.result && !two.result)
      delete e.fault
      e.outputLimit = { ...one.limit, source }
    } else {
      assert(one.result && two.result && !one.limit && !two.limit)
      assert.deepEqual(one.result, two.result)
      const v = boundedInspection(code, one.result)
      assert(!v.ok && v.log.trim())
      e.checks.push({ ...v, source, target: t.statementHash, panel })
    }
  }
  const detail = {
    seal,
    entries,
    tip: b.digest,
    used: index + 1,
    records: hash(records),
    diagnosticMs,
    lastCheck: previous,
  }
  return { detail, charges }
}
