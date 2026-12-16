// Offline only. No writer or reservation API. Keep every partial outside the
// sealed evidence directory and distinguish conditional theorems in the result.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { type Target, type Split } from '../../server/campaign/assembly.ts'
import { query, term, type Checked, type Query } from '../../server/campaign/ladder-lean.ts'
import { partialProof } from '../../server/campaign/ladder-recovery.ts'
import { environment, hash } from '../../server/campaign/manifest.ts'
import { retain, root } from '../../server/campaign/store.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'

// A different wall timeout can diagnose missing evidence. It can never
// supply a missing verdict to the ledger, regardless of the outcome.
export function reviewTimeout(
  q: Query,
  fault: unknown,
  check: (q: Query, mode: 'diagnostic') => Checked,
) {
  assert(q.kind === 'helper' && fault === 'Worker timed out')
  const a = check(q, 'diagnostic'),
    b = check(q, 'diagnostic')
  assert(
    a.worker &&
      b.worker &&
      a.worker !== b.worker &&
      a.source === sha(q.code) &&
      a.source === b.source,
  )
  assert(a.ok === b.ok && a.log === b.log)
  return { id: q.id, scored: false, checks: [a, b] }
}
export function reviewInterrupted(
  rows: ReturnType<BudgetLedger['events']>,
  invoke: (q: Query, mode?: 'diagnostic') => Checked,
) {
  const first = rows[0],
    end = rows.at(-1)
  assert(first.kind === 'decision' && end?.kind === 'decision' && end.detail.stop === 'halted')
  const p = first.detail.plan as { targets: Target[]; environment: ReturnType<typeof environment> }
  const current = environment()
  assert.equal(p.environment.image, current.image)
  const events = rows.flatMap((e) =>
    e.kind === 'decision' ? [{ ...e.detail, run: e.run } as Record<string, unknown>] : [],
  )
  const checks = events
    .filter((e) => e.check && e.data)
    .map((e) => ({ q: e.check as Query, v: e.data as Checked, run: e.run }))
  const prior = new Set(checks.map((x) => x.v.worker))
  const path = join(root, 'checks', 'lts-review-' + end.digest)
  mkdirSync(path, { recursive: true, mode: 0o700 })
  function check(q: Query, mode?: 'diagnostic') {
    retain(join(path, sha(q.code) + '.lean'), q.code)
    const v = invoke(q, mode)
    assert(v.worker && !prior.has(v.worker) && v.source === sha(q.code))
    prior.add(v.worker)
    return v
  }
  const partials = []
  for (const row of events.filter((x) => x.split)) {
    const split = row.split as Split
    if (split.facts.length !== 2) continue
    const t = p.targets.find((t) => hash(t) === split.target)
    assert(t)
    const helpers = checks.filter(
      (x) =>
        x.run === row.run &&
        x.v.ok &&
        x.q.kind === 'helper' &&
        /#print axioms psFact[12]\n$/.test(x.q.code),
    )
    if (new Set(helpers.map((x) => x.v.source)).size !== 1) continue
    const code = helpers[0].q.code
    const i = code.endsWith('psFact1\n') ? 0 : 1
    const part = partialProof(
      t,
      split,
      i,
      code,
      helpers.map((x) => x.v),
    )
    const verify = () => check(query(t, part.code, 'helper'))
    const a = verify(),
      b = verify()
    assert(a.ok && b.ok && a.log === b.log)
    const usage = check(term(t, part.code.slice(0, -'#print axioms psConditional\n'.length), 1, i))
    assert(usage.ok && usage.used)
    const deletion = check(query(t, part.deleted, 'helper')),
      missing = check(query(t, part.missing, 'helper'))
    for (const [v, label] of [
      [deletion, part.symbol],
      [missing, part.needed],
    ] as const) {
      assert(!v.ok && v.log.includes('Unknown identifier `' + label + '`'))
    }
    partials.push({
      id: t.id,
      remaining: part.remaining,
      helper: sha(code),
      source: a.source,
      checks: [a, b],
      usage,
      deletion,
      missing,
    })
  }
  const faults = []
  for (const row of events.filter((e) => e.fault && e.check)) {
    const q = row.check as Query
    if (q.kind === 'helper') {
      faults.push(reviewTimeout(q, row.fault, check))
      continue
    }
    assert.equal(q.kind, 'full')
    const replay = check(q)
    assert(!replay.ok && replay.probe && replay.probe.worker !== replay.worker)
    faults.push({ id: q.id, replay })
  }
  const report = {
    ledger: end.digest,
    revision: current.revision,
    calls: 0,
    scored: false,
    partials,
    faults,
  }
  const result = join(path, 'review-' + hash(report) + '.json')
  retain(result, report)
  assert.equal(hash(JSON.parse(readFileSync(result, 'utf8'))), hash(report))
  return { result, calls: 0, scored: false, partials: partials.length, diagnostics: faults.length }
}
