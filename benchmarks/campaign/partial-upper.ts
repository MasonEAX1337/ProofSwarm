import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha, versions } from '../../verifier/official/pins.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { read, root } from '../../server/campaign/store.ts'
import { upperBound } from '../../server/campaign/graph-construction.ts'
import {
  partialUpper,
  decomposeUpper,
  partialSubmission,
} from '../../server/campaign/partial-upper.ts'
import { replayLedger } from '../../server/campaign/ladder.ts'
import { helper, type Target, type Split } from '../../server/campaign/assembly.ts'
import { query, type Checked, type Query } from '../../server/campaign/ladder-lean.ts'
import { upperBoundParent } from './graph-construction.ts'

export async function partialParent(db: BudgetLedger, image: string) {
  const base = await upperBoundParent(db, image)
  const key = upperBound.key,
    dir = join(root, key)
  const r = await replayLedger(db, key)
  assert(
    r.ledger &&
      r.status === 'futility' &&
      r.runs[0].reason === 'repeated' &&
      r.calls === 2 &&
      r.settled === 2 &&
      r.tokens !== null,
  )
  const rows = db.events(key)
  assert.deepEqual(rows, read(join(dir, 'events.json')))
  assert.deepEqual(r, read(join(dir, 'report.json')))
  const { plan, evidence } = read(join(root, 'previews', key + '-' + r.manifest + '.json'))
  assert(
    hash(plan) === r.manifest &&
      hash(evidence) === plan.controls &&
      plan.environment.image === image,
  )
  assert.deepEqual(plan.versions, versions)
  for (const [k, v] of Object.entries(base)) assert.deepEqual(plan[k], v)
  const answers = rows.flatMap((e) =>
    e.kind === 'settle'
      ? e.charges.map(
          (c) => c.evidence!.answer as { thread: string; issue?: string; proof?: string },
        )
      : [],
  )
  const thread = answers[0].thread
  assert(thread && answers.every((a) => a.thread === thread && a.issue === 'command' && !a.proof))
  assert(!base.handoff.threads.includes(thread))
  const replay = read(join(root, 'checks', 'upper-bound', 'replay.json')).replay as string
  assert.match(replay, /^[a-f0-9]{64}$/)
  const data = read(join(root, 'checks', key + '-replay-' + replay + '.json'))
  assert(hash(data) === replay && data.ledger === r.ledger && data.calls === 0)
  const checked = rows.flatMap((e) =>
    e.kind === 'decision' && e.detail.check
      ? [{ q: e.detail.check as Query, v: e.detail.data as Checked }]
      : [],
  )
  assert(checked.length === 5 && data.results.length === checked.length)
  const workers = new Set<string>()
  const files = checked.map(({ q, v }, i) => {
    const { worker, ...detail } = v
    const { worker: copy, ...other } = data.results[i]
    assert.deepEqual(detail, other)
    for (const w of [worker, copy]) {
      assert(w && !workers.has(w))
      workers.add(w)
    }
    const file = v.source + '.lean'
    assert.equal(sha(q.code), v.source)
    assert.equal(readFileSync(join(dir, 'sources', file), 'utf8'), q.code)
    return [file, v.source]
  })
  assert.deepEqual(read(join(root, 'receipts', key + '.json')), {
    manifest: r.manifest,
    ledger: r.ledger,
    files: files.sort(),
  })
  return {
    ...base,
    study: partialUpper.key,
    feedback: 'partial-upper-v1' as const,
    priorStop: { ledger: r.ledger, replay },
    handoff: { ...base.handoff, threads: [...base.handoff.threads, thread] },
  }
}

// No reference answers or problem-specific reductions. Exercise the exact
// partial submission route with one proved step, then with two open steps.
export async function rehearsePartial(t: Target, s: Split, check: (q: Query) => Promise<Checked>) {
  const facts = ['∀ n : ℕ, n ≤ n + 1', '∀ n : ℕ, n ≤ n + 2']
  const dummy = { ...s, facts: [facts.map((f) => '(' + f + ')').join(' ∧ '), s.facts[1]] }
  for (const count of [1, 2]) {
    const proof = [
      'have firstStep : ' + facts[0] + ' := by',
      '  intro n',
      ...(count === 1 ? ['  omega'] : []),
      'have secondStep : ' + facts[1] + ' := by',
      '  intro n',
      'exact ⟨firstStep, secondStep⟩',
    ].join('\n')
    const parsed = partialSubmission(JSON.stringify({ proof, note: '' }))
    assert(parsed.ok && parsed.tactic === proof)
    const q = query(t, helper(t, dummy, 0, proof), 'helper')
    q.countErrors = true
    const rejection = await check(q)
    assert(!rejection.ok && rejection.errors === count, rejection.log)
    const result = await decomposeUpper(t, dummy, proof, rejection, check)
    assert(result.qualified && result.split?.facts.length === count, JSON.stringify(result))
    assert.deepEqual(result.split.facts, facts.slice(2 - count))
  }
}
