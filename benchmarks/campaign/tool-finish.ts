// Read-only review of the exhausted block. The dispatchable plans are a slice
// of the existing seal. This cannot issue a key or fund another attempt.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { audit, report, type Plan } from '../../server/campaign/director.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { read, root } from '../../server/campaign/store.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { deadlineReceipt } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { afterTimeout } from './tool-balance.ts'
import { inventoryNames } from './solo-first.ts'
import { limits } from './tool-panel.ts'

type Status = Pick<
  ReturnType<typeof report>,
  'key' | 'ledger' | 'fault' | 'calls' | 'elapsedMs' | 'pending' | 'unknown' | 'tokens' | 'closed'
>
export function unopenedBlock(plans: Plan[], rows: Status[]) {
  assert.equal(plans.length, 6)
  assert.equal(rows.length, plans.length)
  for (const [i, p] of plans.entries()) {
    const r = rows[i],
      expected = afterTimeout[i]
    assert.equal(p.key, expected.key)
    assert.equal(r.key, p.key)
    assert.equal(p.tools, expected.tools)
    assert.equal(p.cases.length, 1)
    assert.equal(p.cases[0].target.id, expected.id)
    assert(!r.pending && !r.unknown && r.tokens !== null)
    if (i < 3) {
      assert(
        r.ledger &&
          r.calls === p.limits.calls &&
          r.tokens > 0 &&
          r.tokens <= p.limits.tokens &&
          r.elapsedMs >= 0 &&
          r.elapsedMs <= 1000 * p.limits.seconds,
      )
      assert.equal(r.closed, i < 2)
      assert.equal(r.fault, i < 2 ? null : 'verifier_unavailable')
    } else {
      assert(
        !r.closed &&
          !r.fault &&
          r.ledger === undefined &&
          r.calls === 0 &&
          r.tokens === 0 &&
          r.elapsedMs === 0,
      )
      assert.deepEqual(p.cases[0].cards, [])
      assert.deepEqual(p.limits, limits)
      assert.deepEqual(p.total, limits)
    }
  }
  return plans.slice(3)
}

const seal = 'cc9aea5b3c22cd1f10fac4bb85c7be0bbf4121c60602893703f2e2eacdd1533e'
const heads = [
  '056e1a3e907fa4cd69244f122bc78a59a426ccdfc8db515e549daa789c39b3c3',
  'd6ad8b73d670f1b1189bd5084af473cd6f0a0c07159bd3f1dc6595caebef1bb5',
  'cfccb2ff55e098fab0976e8530edf464e6bb559bf2d18aff99cd06b3c646add7',
]
export async function reviewBlock(db: BudgetLedger, live: string) {
  const sealed = read(join(live, 'manifest.json'))
  assert.equal(hash(sealed), seal)
  const plans: Plan[] = sealed.plans
  const rows = plans.slice(0, 3).map((p) => db.events(p.key))
  assert.deepEqual(
    rows.map((r) => r.at(-1)?.digest),
    heads,
  )
  const names = inventoryNames()
  assert.equal(hash(names), sealed.scope.index)
  for (const p of plans.slice(0, 2)) await audit(db, p, undefined, names)
  const last = rows[2],
    start = last.at(-3)!,
    fail = last.at(-2)!,
    end = last.at(-1)!
  assert(start.kind === 'decision' && fail.kind === 'decision' && end.kind === 'decision')
  assert(
    !fail.detail.fresh &&
      fail.detail.fault === 'verifier_unavailable' &&
      end.detail.fault === 'campaign_interrupted',
  )
  const q = fail.detail.check as { code: string; kind: string }
  assert.equal(q.kind, 'helper')
  assert.equal(sha(q.code), start.detail.verifying)
  assert.equal(readFileSync(join(live, plans[2].key, sha(q.code) + '.lean'), 'utf8'), q.code)
  const raw = readFileSync(
    join(root, 'checks', 'tool-match', 'timeout', 'worker-events.txt'),
    'utf8',
  )
  assert.equal(sha(raw), 'd250c29f53fdf1bbc027ca6dbc261093ee3654d8d455a5219f406c5dd93965e3')
  const log = raw.trim().split('\n')
  assert(
    deadlineReceipt(
      log[0].split(' ')[2],
      log.slice(2, 5).join('\n'),
      start.time,
      fail.time,
      360000,
    ),
  )
  return {
    plans,
    anchor: { seal, heads, trace: sha(raw) },
    omitted: rows.flat().map((r) => r.digest),
  }
}
