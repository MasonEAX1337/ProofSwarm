// Post-study analysis. Takes a verified replay, never a writer or an allowance.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { assertPinned, sha } from '../../verifier/official/pins.ts'
import { read, retain, root } from '../../server/campaign/store.ts'
import { hash, environment } from '../../server/campaign/manifest.ts'
import { selection } from '../../server/campaign/selection.ts'
import { pairedGaps, qualifyPair } from '../../server/campaign/paired-gaps.ts'
import { replayLog } from '../../server/campaign/ladder-recovery.ts'
import type { Checked, Query } from '../../server/campaign/ladder-lean.ts'
import type { Target } from '../../server/campaign/assembly.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'

export async function reviewPairs(db: BudgetLedger, digest: string, verify: (q: Query) => Checked) {
  assertPinned()
  assert.match(digest, /^[a-f0-9]{64}$/)
  const key = selection.key,
    rows = db.events(key),
    first = rows[0],
    last = rows.at(-1)
  assert(first?.kind === 'decision' && last?.kind === 'decision' && last.detail.stop === 'futility')
  const plan = first.detail.plan as {
    targets: Target[]
    environment: ReturnType<typeof environment>
  }
  const env = environment()
  assert.equal(plan.environment.image, env.image)
  const evidence = read(join(root, 'checks', key + '-replay-' + digest + '.json'))
  assert(hash(evidence) === digest && evidence.ledger === last.digest && evidence.calls === 0)
  const prior = rows.flatMap((r) =>
    r.kind === 'decision' && r.detail.check
      ? [{ q: r.detail.check as Query, v: r.detail.data as Checked }]
      : [],
  )
  assert(prior.length > 0 && evidence.results.length === prior.length)
  const workers = new Set<string>()
  function add(worker: string) {
    assert(worker && !workers.has(worker))
    workers.add(worker)
  }
  for (const [i, { q, v }] of prior.entries()) {
    const copy: Checked = evidence.results[i]
    assert(q.id === plan.targets[0].id && q.kind === 'full' && !v.ok && !copy.ok)
    assert(
      sha(q.code) === v.source &&
        v.source === copy.source &&
        replayLog(copy.log) === replayLog(v.log),
    )
    assert.deepEqual(copy.probe?.sites, v.probe?.sites)
    assert.equal(copy.probe?.feedback, v.probe?.feedback)
    add(v.worker)
    add(copy.worker)
    if (v.probe && copy.probe) {
      add(v.probe.worker)
      add(copy.probe.worker)
    }
  }
  const checks: { q: Query; v: Checked; ms: number }[] = [],
    decisions = []
  const results = new Map<string, boolean>()
  for (const { q, v } of prior) {
    const t = plan.targets[0]
    const s = pairedGaps(t, q.code, v)
    if (!s) {
      decisions.push({ source: v.source, action: 'abstain' })
      continue
    }
    const split = hash(s)
    const duplicate = results.has(split)
    if (!duplicate)
      results.set(
        split,
        await qualifyPair(t, s, async (query) => {
          const start = Date.now()
          const result = verify(query)
          add(result.worker)
          checks.push({ q: query, v: result, ms: Date.now() - start })
          console.error('Offline pair control', checks.length, query.kind, result.ok)
          return result
        }),
      )
    decisions.push({
      source: v.source,
      split,
      action: duplicate ? 'duplicate' : 'check',
      qualified: results.get(split),
    })
  }
  const data = {
    calls: 0,
    scored: false,
    env,
    ledger: last.digest,
    replay: digest,
    decisions,
    checks,
  }
  const receipt = hash(data)
  retain(join(root, 'checks', key + '-pairs-' + receipt + '.json'), data)
  return {
    calls: 0,
    scored: false,
    attempts: prior.length,
    actions: decisions.map((d) => d.action),
    candidates: results.size,
    qualified: [...results.values()].filter(Boolean).length,
    workers: checks.length,
    ms: checks.reduce((a, c) => a + c.ms, 0),
    receipt,
  }
}
