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
import {
  gap,
  qualifyGap,
  setupOnly,
  specialist,
  redirected,
} from '../../server/campaign/late-handoff.ts'
import { measuredSites, replayLog } from '../../server/campaign/ladder-recovery.ts'
import { soloFirst, route } from '../../server/campaign/solo-first.ts'
import { type Query, type Checked } from '../../server/campaign/ladder-lean.ts'
import { helper } from '../../server/campaign/assembly.ts'
import { diagnose, probe } from '../../server/campaign/counterexamples.ts'
import { counting } from '../../server/campaign/prime-counting.ts'
import { countingReduction } from '../../server/campaign/exploration.ts'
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

// Reconstruct the opening from the first settled answer, its independent
// replay and the offline benchmark. Never pass later work to the writer.
export async function guidedParent(db: BudgetLedger, image: string) {
  const { plan } = await parent(db, image)
  const key = specialist.key
  const report = await replayLedger(db, key)
  const rows = db.events(key),
    first = rows[0]
  assert(
    first?.kind === 'decision' &&
      report.status === 'futility' &&
      report.calls === 2 &&
      report.tokens !== null,
  )
  const prior = first.detail.plan as Plan & { versions: typeof versions }
  const receipt = read(join(root, 'receipts', key + '.json'))
  assert.equal(report.manifest, hash(prior))
  assert.equal(receipt.manifest, report.manifest)
  assert.equal(receipt.ledger, report.ledger)
  assert.deepEqual(rows, read(join(root, key, 'events.json')))
  assert.deepEqual(prior.handoff, plan.handoff)
  assert.deepEqual(prior.targets, plan.targets)
  assert.deepEqual(prior.versions, versions)
  assert.equal(prior.environment.image, image)
  const answers = rows.flatMap((e) =>
    e.kind === 'settle'
      ? e.charges.map((c) => c.evidence!.answer as { proof: string; thread: string })
      : [],
  )
  const [{ proof, thread }] = answers
  assert(
    thread && answers.every((a) => a.thread === thread) && !plan.handoff.threads.includes(thread),
  )
  const code = helper(plan.targets[0], plan.handoff.split, 0, proof)
  const checks = rows.flatMap((e) =>
    e.kind === 'decision' && e.detail.check
      ? [{ q: e.detail.check as Query, v: e.detail.data as Checked }]
      : [],
  )
  const index = checks.findIndex((c) => c.q.code === code)
  assert(index === 4 && checks[index].q.kind === 'helper')
  const rejection = checks[index].v
  assert(!rejection.ok && rejection.source === sha(code))
  assert.equal(readFileSync(join(root, key, 'sources', rejection.source + '.lean'), 'utf8'), code)
  const { replay } = read(join(root, 'checks', 'specialist', 'replay.json'))
  assert.match(replay, /^[a-f0-9]{64}$/)
  const audit = read(join(root, 'checks', key + '-replay-' + replay + '.json'))
  assert(hash(audit) === replay && audit.ledger === report.ledger && audit.calls === 0)
  const { worker, ...replayed } = audit.results[index]
  assert(worker && !checks.some((c) => c.v.worker === worker))
  assert.deepEqual({ ...replayed, worker: rejection.worker }, rejection)
  const benchmark = read(join(root, 'checks', 'counterexamples', 'benchmark-final.json')).receipt
  assert.match(benchmark, /^[a-f0-9]{64}$/)
  const saved = read(join(root, 'checks', 'counterexamples-' + benchmark + '.json'))
  assert(
    hash(saved) === benchmark && saved.summary.ledger === report.ledger && saved.image === image,
  )
  const result = saved.results[0]
  assert(result.parent === rejection.source && result.action === 'redirect')
  // The live check must regenerate this certificate. Saved prompt text is
  // never trusted or copied into the opening.
  let next = 0
  const decision = await diagnose(
    plan.targets[0],
    probe(plan.targets[0], code, rejection)!,
    async (q) => {
      const id = saved.checks[next++]
      assert.match(id, /^[a-f0-9]{64}$/)
      const check = read(join(root, 'checks', 'counterexample-' + id + '.json'))
      assert(hash(check) === id && check.v.source === sha(q.code))
      assert.deepEqual(check.q, q)
      return check.v
    },
  )
  assert(decision.action === 'redirect' && decision.certificate === result.certificate)
  assert(decision.searches.length === 2 && decision.searches.every((s) => s.status === 'found'))
  return {
    ...plan,
    study: redirected.key,
    feedback: 'counterexamples-v1' as const,
    handoff: { ...plan.handoff, threads: [...plan.handoff.threads, thread] },
    history: { ...plan.history, recovery: report.manifest, recoveryReplay: replay, benchmark },
    opening: { ledger: report.ledger!, proof, rejection, certificate: decision.certificate },
  }
}

// Derive the new assignment from the same audited reduction and close the
// prior writer identities. No rejected body enters this specialist's prompt.
export async function countingParent(db: BudgetLedger, image: string) {
  const base = await guidedParent(db, image)
  const key = redirected.key
  const report = await replayLedger(db, key)
  const rows = db.events(key),
    first = rows[0]
  assert(
    first?.kind === 'decision' &&
      report.status === 'futility' &&
      report.settled === 1 &&
      report.calls === 1 &&
      report.tokens !== null,
  )
  const p = first.detail.plan as Plan & { versions: typeof versions }
  assert.equal(report.manifest, hash(p))
  assert.equal(p.environment.image, image)
  assert.deepEqual(p.versions, versions)
  for (const [field, value] of Object.entries(base))
    assert.deepEqual((first.detail.plan as Record<string, unknown>)[field], value)
  assert.deepEqual(rows, read(join(root, key, 'events.json')))
  assert.deepEqual(report, read(join(root, key, 'report.json')))
  const receipt = read(join(root, 'receipts', key + '.json'))
  assert.equal(receipt.manifest, report.manifest)
  assert.equal(receipt.ledger, report.ledger)
  const { replay } = read(join(root, 'checks', 'redirected', 'replay.json'))
  assert.match(replay, /^[a-f0-9]{64}$/)
  const evidence = read(join(root, 'checks', key + '-replay-' + replay + '.json'))
  assert(hash(evidence) === replay && evidence.ledger === report.ledger && evidence.calls === 0)
  const checked = rows.flatMap((r) =>
    r.kind === 'decision' && r.detail.check
      ? [{ q: r.detail.check as Query, v: r.detail.data as Checked }]
      : [],
  )
  const workers = new Set(checked.map((c) => c.v.worker))
  assert(checked.length === evidence.results.length && workers.size === checked.length)
  for (const [i, { q, v }] of checked.entries()) {
    const copy = evidence.results[i]
    assert(copy.worker && !workers.has(copy.worker) && v.source === sha(q.code))
    workers.add(copy.worker)
    assert.equal(readFileSync(join(root, key, 'sources', v.source + '.lean'), 'utf8'), q.code)
    assert.deepEqual({ ...copy, worker: v.worker }, v)
  }
  const threads = rows.flatMap((e) =>
    e.kind === 'settle'
      ? e.charges.map((c) => (c.evidence!.answer as { thread: string }).thread)
      : [],
  )
  assert(threads.length === 1 && threads[0] && !base.handoff.threads.includes(threads[0]))
  const original = base.handoff.split
  const route = countingReduction(base.targets[0], original)
  assert(route)
  return {
    study: counting.key,
    feedback: 'counterexamples-v2' as const,
    targets: base.targets,
    countingParent: original,
    history: {
      ...base.history,
      redirected: report.manifest,
      redirectedLedger: report.ledger,
      redirectedReplay: replay,
      assignment: sha(route.split.facts[0]),
    },
    handoff: {
      ...base.handoff,
      split: route.split,
      threads: [...base.handoff.threads, ...threads],
    },
  }
}
