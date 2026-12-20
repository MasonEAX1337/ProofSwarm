import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { hash } from './manifest.ts'
import { audit, recoveryKey, report, type Plan } from './director.ts'
import type { BudgetLedger } from '../forecast/ledger.ts'

export const continuationKey = 'director-continuation-01'
export const parent = {
  scope: 'ee00d827df1fe4dd8245938e33231f30969e23081f7a841ecd2e88c59eea4a8f',
  ledger: '80a9f41b562ef6e0c175b22150deb1c5d91be158107cb9afe71829e654b50a86',
  replay: 'de61e5c32b85a93855bf1587a973428164c83daf9b510ac42e45c869c7bb4ae7',
}
// The two possible scopes share one nonrenewable ledger and one local marker.
// Cases are always taken from the authenticated parent manifest in order.
export function continuation(all: Plan['cases'], scope: string) {
  assert(all.length === 4 && (scope === 'both' || scope === 'untouched'))
  const cases = all.slice(scope === 'both' ? 2 : 3)
  const limits = { calls: 5, tokens: 325000, seconds: 7200 }
  const n = cases.length
  const total = { calls: n * limits.calls, tokens: n * limits.tokens, seconds: n * limits.seconds }
  return { key: continuationKey, cases, limits, total, protocol: 'phase-aware-v1' as const }
}

export async function verifyParent(
  db: BudgetLedger,
  original: Plan,
  replay: { ledger: string; interruption: string; receipts: unknown[] },
  names: readonly string[],
) {
  assert.equal(hash(original), parent.scope)
  assert.equal(hash(replay), parent.replay)
  assert.equal(replay.ledger, parent.ledger)
  const status = report(db, recoveryKey)
  assert(status.ledger === parent.ledger && !status.closed && !status.pending)
  assert.equal(status.calls, 14)
  assert.equal(status.tokens, 310247)
  assert.deepEqual(
    status.assignments.map((x) => x.id),
    original.cases.slice(0, 3).map((c) => c.target.id),
  )
  assert.deepEqual(
    status.results.map((x) => x.reason),
    ['verified', 'reserve'],
  )
  const review = await audit(db, original, undefined, names, 'interrupted')
  assert(review.interruption === 'unexpected_phase' && replay.interruption === review.interruption)
  const events = db.events(recoveryKey)
  assert.equal(
    replay.receipts.length,
    events.filter((r) => r.kind === 'decision' && r.detail.check).length,
  )
  const ids = events.flatMap((r) =>
    r.kind === 'settle'
      ? r.charges.flatMap((c) => {
          const t = c.evidence?.turn as { thread: string } | undefined
          return t ? [sha(t.thread)] : []
        })
      : [],
  )
  return [...new Set([...(original.excludedThreads ?? []), ...ids])]
}
