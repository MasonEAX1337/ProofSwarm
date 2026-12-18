// The operator supplies no mathematical input. Reconstruct the exact assignment
// from the closed selection study, its replay and the two offline reviews.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha, versions } from '../../verifier/official/pins.ts'
import { byId } from '../../server/official.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { replayLedger, type Plan } from '../../server/campaign/ladder.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { read, root } from '../../server/campaign/store.ts'
import { selection } from '../../server/campaign/selection.ts'
import { validateSelectionControls } from '../../server/campaign/selection-target.ts'
import { replayLog } from '../../server/campaign/ladder-recovery.ts'
import { pairedGaps, qualifyPair } from '../../server/campaign/paired-gaps.ts'
import { construction } from '../../server/campaign/graph-construction.ts'
import type { Query, Checked } from '../../server/campaign/ladder-lean.ts'
import { inventoryNames } from './solo-first.ts'
import { screenArchive } from './selection.ts'

export async function constructionParent(db: BudgetLedger, image: string) {
  const key = selection.key,
    dir = join(root, key),
    reviews = join(root, 'checks')
  const report = await replayLedger(db, key, inventoryNames())
  assert(
    report.status === 'futility' &&
      report.ledger &&
      report.calls === 3 &&
      report.settled === 3 &&
      report.tokens !== null,
  )
  const rows = db.events(key)
  assert.deepEqual(rows, read(join(dir, 'events.json')))
  assert.deepEqual(report, read(join(dir, 'report.json')))
  const preview = read(join(root, 'previews', key + '-' + report.manifest + '.json'))
  const p = preview.plan as Plan & { versions: typeof versions; screen: { digest: string } }
  assert(
    hash(p) === report.manifest &&
      hash(preview.evidence) === p.controls &&
      p.environment.image === image,
  )
  assert.deepEqual(p.versions, versions)
  assert.deepEqual(p.screen, await screenArchive(db, undefined, p.screen.digest))
  const [t] = p.targets
  validateSelectionControls(t, preview.evidence)
  const target = byId(t.id)?.official
  assert(
    target &&
      !target.reference &&
      target.target === 'type_of% @' + t.decl &&
      target.module === t.module,
  )
  const prior = rows.flatMap((e) =>
    e.kind === 'decision' && e.detail.check
      ? [{ q: e.detail.check as Query, v: e.detail.data as Checked }]
      : [],
  )
  const workers = new Set<string>()
  function add(v: Checked) {
    for (const w of [v.worker, ...(v.probe ? [v.probe.worker] : [])]) {
      assert(w && !workers.has(w))
      workers.add(w)
    }
  }
  function evidence(kind: string, digest: string) {
    assert.match(digest, /^[a-f0-9]{64}$/)
    const data = read(join(reviews, key + '-' + kind + '-' + digest + '.json'))
    assert(hash(data) === digest && data.ledger === report.ledger && data.calls === 0)
    return data
  }
  const replay = read(join(reviews, 'selection', 'replay.json')).replay as string
  const results: Checked[] = evidence('replay', replay).results
  assert(prior.length === 3 && results.length === prior.length)
  const files = prior.map(({ q, v }, i) => {
    const copy = results[i]
    assert(
      !v.ok &&
        !copy.ok &&
        q.kind === 'full' &&
        q.id === t.id &&
        v.source === sha(q.code) &&
        copy.source === v.source,
    )
    assert.equal(replayLog(copy.log), replayLog(v.log))
    assert.deepEqual(copy.probe?.sites, v.probe?.sites)
    assert.equal(copy.probe?.feedback, v.probe?.feedback)
    add(v)
    add(copy)
    const file = v.source + '.lean'
    assert.equal(readFileSync(join(dir, 'sources', file), 'utf8'), q.code)
    return [file, v.source]
  })
  assert.deepEqual(read(join(root, 'receipts', key + '.json')), {
    manifest: report.manifest,
    ledger: report.ledger,
    files: files.sort(),
  })
  const [split, again, third] = prior.map(({ q, v }) => pairedGaps(t, q.code, v))
  assert(split && hash(split) === construction.split && !third)
  assert.deepEqual(again, split)
  const receipts: string[] = []
  for (const review of ['pairs', 'pair-repeat']) {
    const digest = read(join(reviews, 'selection', review + '.json')).receipt as string
    const data = evidence('pairs', digest)
    assert(data.env.image === image && data.replay === replay && data.scored === false)
    assert.deepEqual(
      data.decisions,
      prior.map(({ v }, i) =>
        i === 2
          ? { source: v.source, action: 'abstain' }
          : {
              source: v.source,
              split: construction.split,
              action: i ? 'duplicate' : 'check',
              qualified: true,
            },
      ),
    )
    let index = 0
    assert(
      await qualifyPair(t, split, async (q) => {
        const check = data.checks[index++]
        assert.deepEqual(check.q, q)
        add(check.v)
        return check.v
      }),
    )
    assert.equal(index, data.checks.length)
    receipts.push(digest)
  }
  const threads = [
    ...new Set(
      rows.flatMap((e) =>
        e.kind === 'settle'
          ? e.charges.map((c) => (c.evidence!.answer as { thread: string }).thread)
          : [],
      ),
    ),
  ]
  assert(threads.length === 1 && threads[0])
  return {
    targets: [t],
    study: construction.key,
    feedback: 'construction-v1' as const,
    handoff: { parent: report.ledger, source: prior[0].v.source, split, threads },
    replay,
    receipts,
  }
}
