// Read only the audited parent. No replacement statement or caller-supplied
// solution. The old sources remain private, including the failed local proof.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sha, versions } from '../../verifier/official/pins.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import { byId } from '../../server/official.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { read, root } from '../../server/campaign/store.ts'
import { replayLedger, type Plan } from '../../server/campaign/ladder.ts'
import { gap, qualifyGap, setupOnly, specialist } from '../../server/campaign/late-handoff.ts'
import { measuredSites, replayLog } from '../../server/campaign/ladder-recovery.ts'
import { soloFirst, route } from '../../server/campaign/solo-first.ts'
import { type Query, type Checked } from '../../server/campaign/ladder-lean.ts'
import { inventoryNames } from './solo-first.ts'

// The approved subproblem is fixed independently of the selection heuristic.
const statement = '988aac33ed7774d9656334ef43ac449e87673650fe349fd2ddb585db9fd6999f'
const key = soloFirst.key

export async function parent(db: BudgetLedger, image: string) {
  const report = await replayLedger(db, key, inventoryNames())
  const rows = db.events(key),
    first = rows[0],
    dir = join(root, key)
  const receipt = read(join(root, 'receipts', key + '.json'))
  assert(first?.kind === 'decision' && report.status === 'futility' && report.tokens !== null)
  assert.deepEqual(rows, read(join(dir, 'events.json')))
  assert.deepEqual(report, read(join(dir, 'report.json')))
  const p = first.detail.plan as Plan & { versions: typeof versions }
  assert.equal(report.manifest, hash(p))
  assert.equal(p.environment.image, image)
  assert.deepEqual(p.versions, versions)
  assert.equal(receipt.ledger, report.ledger)
  assert.equal(receipt.manifest, report.manifest)
  const [target] = p.targets
  const live = byId(target.id)
  assert(
    live?.official &&
      !live.official.reference &&
      live.official.module === target.module &&
      live.official.target === 'type_of% @' + target.decl,
  )
  const checked = rows.flatMap((e) =>
    e.kind === 'decision' && e.detail.check
      ? [{ run: e.run, q: e.detail.check as Query, v: e.detail.data as Checked }]
      : [],
  )
  const files = checked.map(({ q, v }) => {
    assert(!v.ok && q.id === target.id && v.source === sha(q.code))
    const f = v.source + '.lean'
    assert.equal(readFileSync(join(dir, 'sources', f), 'utf8'), q.code)
    return [f, v.source]
  })
  assert.deepEqual(files.sort(), receipt.files)
  const review = read(join(root, 'checks', 'solo-first', 'replay.json'))
  assert.match(review.replay, /^[0-9a-f]{64}$/)
  const replay = read(join(root, 'checks', key + '-replay-' + review.replay + '.json'))
  assert.equal(hash(replay), review.replay)
  assert.equal(replay.ledger, report.ledger)
  assert.equal(replay.calls, 0)
  assert.equal(replay.results.length, checked.length)
  const workers = new Set(checked.map((c) => c.v.worker))
  assert.equal(workers.size, checked.length)
  for (const [i, { v }] of checked.entries()) {
    const r: Checked = replay.results[i]
    assert(r.source === v.source && !r.ok && r.worker && !workers.has(r.worker))
    assert.equal(replayLog(r.log), replayLog(v.log))
    workers.add(r.worker)
  }
  const cooperative = checked.filter((c) => c.run === target.id + '/cooperative')
  const best = cooperative
    .map(({ q, v }, i) => ({ source: v.source, split: gap(target, q.code, v), turn: i + 1 }))
    .find((x) => x.split && sha(x.split.facts[0]) === statement)
  assert(best?.split && best.turn === 5, 'Missing approved reduction')
  const threads = [
    ...new Set(
      rows.flatMap((e) =>
        e.kind === 'settle'
          ? e.charges.map((c) => (c.evidence!.answer as { thread: string }).thread)
          : [],
      ),
    ),
  ]
  assert(threads.length === 4 && threads.every(Boolean))
  const handoff = {
    parent: report.ledger as string,
    source: best.source,
    split: best.split,
    threads,
  }
  const plan = {
    study: specialist.key,
    feedback: 'adaptive-v2' as const,
    targets: [target],
    history: {
      parent: key,
      manifest: report.manifest,
      replay: review.replay,
      turn: best.turn,
      statement,
    },
    handoff,
  }
  return { plan, cooperative, rows, workers }
}

// Only the first routing divergence is interpretable. Test the later extraction
// and repeated responses separately on the observed scripts, without inferring
// what a hypothetical alternative writer would have returned.
export async function benchmarkHandoff(
  db: BudgetLedger,
  image: string,
  worker: (q: Query) => Checked,
) {
  const { plan, cooperative, rows, workers } = await parent(db, image)
  const start = Date.now()
  const verify = (q: Query) => {
    const v = worker(q)
    assert(v.source === sha(q.code) && v.worker && !workers.has(v.worker))
    workers.add(v.worker)
    if (v.probe) {
      assert(v.probe.worker && !workers.has(v.probe.worker))
      workers.add(v.probe.worker)
    }
    return v
  }
  const second = cooperative[1]
  const recovered = verify(second.q)
  assert(!recovered.ok && recovered.probe?.sites && !measuredSites(second.v))
  assert.equal(replayLog(recovered.log), replayLog(second.v.log))
  const first = rows.find(
    (e) => e.kind === 'decision' && e.detail.afterCalls === 2 && e.detail.route,
  )
  assert(first?.kind === 'decision' && first.detail.route === 'unmeasured')
  const left = { ...(first.detail.available as { seconds: number; tokens: number; calls: number }) }
  left.seconds -= (Date.now() - start) / 1000
  const counts = [cooperative[0].v, recovered].map((v) => ({
    source: v.source,
    errors: measuredSites(v)?.length,
  }))
  const decision = route(counts, left)
  assert.equal(decision, 'split')
  const setup = rows
    .flatMap((e) => (e.kind === 'settle' && e.run.endsWith('/solo') ? e.charges : []))
    .filter((c) => setupOnly((c.evidence!.answer as { proof?: string }).proof ?? ''))
  assert.equal(setup.length, 5)
  assert(await qualifyGap(plan.targets[0], plan.handoff.split, async (q) => verify(q)))
  return {
    calls: 0,
    ledger: plan.handoff.parent,
    counts,
    decision,
    qualified: plan.handoff.source,
    setup: setup.length,
    afterRepeat: setup.slice(2).reduce((n, c) => n + c.tokens!, 0),
    ms: Date.now() - start,
  }
}
