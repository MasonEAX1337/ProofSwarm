// Offline post-study analysis, gated on a matching audit and replay. No writer.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { assertPinned, sha } from '../../verifier/official/pins.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import type { Target, Split } from '../../server/campaign/assembly.ts'
import { environment, hash } from '../../server/campaign/manifest.ts'
import { read, retain, root } from '../../server/campaign/store.ts'
import { partialUpper } from '../../server/campaign/partial-upper.ts'
import { reviewGaps } from '../../server/campaign/partial-review.ts'
import type { Query, Checked } from '../../server/campaign/ladder-lean.ts'

export async function reviewPartial(
  db: BudgetLedger,
  digest: string,
  verify: (q: Query) => Checked,
) {
  assertPinned()
  assert.match(digest, /^[a-f0-9]{64}$/)
  const key = partialUpper.key,
    rows = db.events(key),
    first = rows[0],
    last = rows.at(-1)
  assert(first?.kind === 'decision' && last?.kind === 'decision' && last.detail.stop === 'futility')
  const plan = first.detail.plan as {
    environment: { image: string }
    targets: Target[]
    handoff: { split: Split }
    feedback: string
  }
  const env = environment()
  assert(plan.environment.image === env.image && plan.feedback === 'partial-upper-v1')
  const replay = read(join(root, 'checks', key + '-replay-' + digest + '.json'))
  assert(hash(replay) === digest && replay.ledger === last.digest && replay.calls === 0)
  const prior = rows.flatMap((e) =>
    e.kind === 'decision' && e.detail.check
      ? [{ q: e.detail.check as Query, v: e.detail.data as Checked }]
      : [],
  )
  assert(prior.length === replay.results.length)
  const workers = new Set<string>()
  function unique(id: string) {
    assert(id && !workers.has(id))
    workers.add(id)
  }
  for (const [i, { q, v }] of prior.entries()) {
    const { worker, ...old } = v
    const { worker: fresh, ...copy } = replay.results[i]
    assert(q.id === plan.targets[0].id && sha(q.code) === v.source)
    assert.equal(readFileSync(join(root, key, 'sources', v.source + '.lean'), 'utf8'), q.code)
    assert.deepEqual(copy, old)
    unique(worker)
    unique(fresh)
  }
  const sources = rows.flatMap((e) =>
    e.kind === 'decision' && e.detail.decomposition
      ? [e.detail.decomposition as { reason: string; parent: string }]
      : [],
  )
  assert(sources.length === 1 && sources[0].reason === 'unqualified')
  const failed = prior.find(({ v }) => v.source === sources[0].parent)
  const bill = rows.find((e) => e.kind === 'settle')
  const answer = bill?.charges[0].evidence?.answer as { proof?: string }
  assert(failed && answer?.proof)
  const fingerprint = () =>
    hash(
      ['benchmarks/campaign/partial-review.ts', 'server/campaign/partial-review.ts'].map((f) =>
        sha(readFileSync(f)),
      ),
    )
  const implementation = fingerprint()
  const checks: { q: Query; v: Checked; ms: number }[] = []
  const result = await reviewGaps(
    plan.targets[0],
    plan.handoff.split,
    answer.proof,
    failed.v,
    (q) => {
      const now = Date.now()
      const v = verify(q)
      unique(v.worker)
      checks.push({ q, v, ms: Date.now() - now })
      console.error('Offline check', checks.length, q.kind, v.ok, Date.now() - now)
      return v
    },
  )
  assert.equal(fingerprint(), implementation)
  const data = {
    calls: 0,
    scored: false,
    env,
    implementation,
    ledger: last.digest,
    replay: digest,
    parent: failed.v.source,
    checks,
    result,
  }
  const receipt = hash(data)
  retain(join(root, 'checks', key + '-review-' + receipt + '.json'), data)
  return {
    calls: 0,
    scored: false,
    workers: checks.length,
    ms: checks.reduce((n, c) => n + c.ms, 0),
    receipt,
    qualified: result.qualified,
    reason: result.reason,
    proved: result.proved.map(({ local, line, source }) => ({ local, line, source })),
    repairs: result.repairs,
    obligations: result.obligations,
  }
}
