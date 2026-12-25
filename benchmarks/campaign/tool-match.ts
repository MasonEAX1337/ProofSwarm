import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { signedIn } from '../../server/adapters.ts'
import { runner } from '../../server/campaign/service.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { retain, read, root } from '../../server/campaign/store.ts'
import { identityQuery, query, runCheck, initialCheck } from '../../server/campaign/ladder-lean.ts'
import { direct } from '../../server/campaign/assembly.ts'
import { conduct, audit, report, type IO, type Plan } from '../../server/campaign/director.ts'
import { runProgram, receipt } from '../../server/campaign/program.ts'
import { writerProcess, model, type Turn } from '../minif2f/threads.ts'
import { independent } from './independent.ts'
import { inventoryNames } from './solo-first.ts'
import {
  parent,
  afterTimeout,
  continuation,
  continuePlans,
  finalComparison,
} from './tool-balance.ts'
import { order, pins, panel, assignments, comparison, limits } from './tool-panel.ts'
import { reviewBlock, unopenedBlock } from './tool-finish.ts'
import {
  selectiveStudy,
  selectiveNames,
  selectiveOrder,
  selectiveAssignments,
  selectiveComparison,
  mayExpand,
} from './selective.ts'

import { pilot, replication, swarmLimits, systems } from './swarm.ts'
import { peerSystem } from '../../server/campaign/swarm.ts'
const swarm =
  process.argv[2] === 'swarm-panel' ? replication : process.argv[2] === 'swarm' ? pilot : undefined
const selective = process.argv[2] === 'selective'
const finish = process.argv[2] === 'finish'
const timeout = finish || process.argv[2] === 'deadline'
const balance = timeout || process.argv[2] === 'balance'
const study = swarm
  ? swarm.study
  : selective
    ? selectiveStudy
    : timeout
      ? 'tool-match-01-deadline'
      : balance
        ? 'tool-match-01-balance'
        : 'tool-match-01'
const folder = join(root, study)
const live = join(folder, 'live'),
  stop = join(live, 'stop')
const manifestPath = join(live, finish ? 'finish-manifest.json' : 'manifest.json')
const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
const status = () =>
  (swarm
    ? swarm.order
    : selective
      ? selectiveOrder
      : timeout
        ? afterTimeout
        : balance
          ? continuation
          : order
  ).map(({ key }) => report(db, key))
function history() {
  const threads = new Set<string>()
  for (const row of db.db.prepare('SELECT DISTINCT campaign FROM events').all())
    for (const entry of db.events(String(row.campaign)))
      if (entry.kind === 'settle')
        for (const c of entry.charges) {
          const t = c.evidence?.turn as Turn | undefined
          if (t?.thread) threads.add(sha(t.thread))
        }
  return [...threads].sort()
}
async function prepare(count: number, offline: boolean) {
  assert(swarm ? count === swarm.names.length : count === (selective ? 2 : 1) || count === 3)
  if (finish)
    assert(!existsSync(manifestPath) && !existsSync(stop), 'Final block already opened or stopped')
  else assert(!existsSync(live) && status().every((r) => !r.ledger), 'Study already opened')
  assert(!balance || count === 3)
  const prior = balance ? await parent(db, timeout) : undefined
  const reviewed = finish ? await reviewBlock(db, live) : undefined
  const untouched = reviewed ? unopenedBlock(reviewed.plans, status()) : undefined
  if (untouched) assert(untouched.every((p) => !existsSync(join(live, p.key))))
  const runtime = pins(),
    pool = panel(
      [...(prior?.omitted ?? []), ...(reviewed?.omitted ?? [])],
      swarm ? swarm.names : selective ? selectiveNames : undefined,
    )
  if (prior) {
    const old = prior.original.scope
    assert.deepEqual(runtime, {
      ...old.runtime,
      runtime: { ...old.runtime.runtime, revision: runtime.runtime.revision },
    })
    assert.equal(pool.pool, old.inventory)
    assert.equal(pool.history, old.history)
    assert.equal(pool.aliases, old.aliases)
  }
  const directory = join(folder, hash({ runtime, pool }))
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const controls: string[] = [],
    workers = new Set<string>()
  for (const [i, t] of pool.targets.entries()) {
    const checks = [
      identityQuery(t),
      query(t, direct(t, 'skip')),
      query(t, direct(t, 'first | rfl | simp | omega')),
    ]
    for (const [j, q] of checks.entries()) {
      const path = join(directory, 'control-' + i + '-' + j + '.json')
      if (offline && !existsSync(path)) {
        const v = await runCheck(q, 'adaptive', true)
        retain(path, { q, v })
      }
      const row = read(path),
        { v } = row
      assert.deepEqual(row.q, q)
      assert(v.source === sha(q.code) && !v.memory && v.ok === (j === 0))
      if (j === 1) assert.match(v.log, /unsolved goals/)
      for (const id of [v.worker, ...(v.probe ? [v.probe.worker] : [])]) {
        assert(id && !workers.has(id))
        workers.add(id)
      }
      controls.push(hash(row))
      if (offline) console.log(t.id, j, 'passed')
    }
  }
  const sample = 'print([n for n in range(20) if n*n==49])'
  const trial = runProgram(sample)
  assert(trial.status === 'data' && trial.source === sha(sample))
  assert.deepEqual(trial.data, [7])
  const excluded = history()
  const scope = {
    runtime,
    history: pool.history,
    aliases: pool.aliases,
    inventory: pool.pool,
    controls,
    index: hash(inventoryNames()),
    prior: hash(excluded),
    count,
    trial: trial.source,
    ...(swarm ? { policy: 'peer-v3', systems } : {}),
    ...(selective ? { policy: 'selective-v1', gate: 'pair-before-third' } : {}),
    ...(prior ? { parent: prior.anchor } : {}),
    ...(reviewed ? { review: reviewed.anchor } : {}),
  }
  const full = (swarm ? swarm.assignments : selective ? selectiveAssignments : assignments)(
    pool.targets,
    scope,
    excluded,
    count,
  )
  const plans = prior ? continuePlans(full, prior) : full
  assert.deepEqual(pins(), runtime)
  if (untouched) {
    // The execution receipt pins this revision. Preserve the original
    // per-assignment scope, including the original exclusion list.
    assert.deepEqual(
      untouched,
      plans.slice(3).map((p, i) => ({
        ...p,
        pins: untouched[i].pins,
        excludedThreads: untouched[i].excludedThreads,
      })),
    )
    return { scope, plans: untouched }
  }
  return { scope, plans }
}
function replayPrograms(p: Plan) {
  const rows = db.events(p.key)
  const actions = rows.flatMap((r) =>
    r.kind === 'settle' ? r.charges.map((c) => (c.evidence?.turn as Turn).response) : [],
  )
  const workers = new Set(
    rows.flatMap((r) =>
      r.kind === 'decision' && r.detail.tool ? [receipt.parse(r.detail.tool).worker] : [],
    ),
  )
  const copies = []
  for (const row of rows)
    if (row.kind === 'decision' && row.detail.tool) {
      const original = receipt.parse(row.detail.tool)
      if (original.status !== 'data' && original.status !== 'empty') continue
      const action = JSON.parse(
        actions[Number(String(row.detail.id).slice(1)) - 1 - p.cases[0].cards.length],
      )
      assert(action.action === 'program' && sha(action.program) === original.source)
      const copy = runProgram(action.program)
      assert(!workers.has(copy.worker) && copy.source === original.source)
      workers.add(copy.worker)
      assert.equal(copy.status, original.status)
      if (original.status === 'data' && copy.status === 'data')
        assert.deepEqual(copy.data, original.data)
      copies.push(copy)
    }
  return copies
}
async function start(manifest: Awaited<ReturnType<typeof prepare>>) {
  const { scope, plans } = manifest
  const names = inventoryNames()
  const seen = new Set(plans[0].excludedThreads)
  if (finish) for (const t of history()) seen.add(t)
  const admit = async () => {
    assert(!process.env.CI && (await signedIn()), 'ChatGPT authentication required')
    assert.deepEqual(pins(), scope.runtime)
  }
  await admit()
  if (finish) assert(!existsSync(manifestPath) && !existsSync(stop))
  else mkdirSync(live, { mode: 0o700 })
  retain(manifestPath, manifest)
  const results = []
  let programs = 0
  for (const [i, p] of plans.entries()) {
    if (existsSync(stop)) break
    const home = join(live, p.key)
    mkdirSync(home, { mode: 0o700 })
    const sessions = new Map<string, ReturnType<typeof writerProcess>>()
    const ask: IO['ask'] = async (format, prompt, deadline, lane) => {
      assert(lane && format === (p.peers ? 'peer' : 'investigator'))
      let session = sessions.get(lane)
      if (!session) {
        session = writerProcess(
          'xhigh',
          format,
          true,
          p.peers ? peerSystem(p.peers, lane) : undefined,
        )
        sessions.set(lane, session)
        const identity = await session.open()
        assert(
          identity.model === model &&
            identity.effort === 'xhigh' &&
            !seen.has(sha(identity.thread)),
        )
        seen.add(sha(identity.thread))
      }
      const remaining = deadline - Date.now()
      assert(remaining > 0)
      try {
        return await session.ask(prompt, remaining)
      } finally {
        if (lane.startsWith('specialist-')) {
          session.close()
          sessions.delete(lane)
        }
      }
    }
    const check: IO['check'] = async (q, fresh) => {
      const path = join(home, sha(q.code) + '.lean')
      retain(path, q.code)
      const archived = { ...q, code: readFileSync(path, 'utf8') }
      assert.deepEqual(archived, q)
      return fresh
        ? independent(archived, 'adaptive', true)
        : swarm || timeout || selective
          ? initialCheck(archived)
          : runCheck(archived, 'adaptive', true)
    }
    try {
      const result = await conduct(db, p, {
        ask,
        check,
        program: runProgram,
        names,
        admit,
        stopping: () => existsSync(stop),
      })
      assert(
        result.closed &&
          !result.fault &&
          !result.pending &&
          !result.unknown &&
          result.tokens !== null &&
          result.elapsedMs <= 1000 * p.limits.seconds &&
          result.calls <= p.limits.calls &&
          result.tokens <= p.limits.tokens,
      )
      await admit()
      const replay = await audit(db, p, undefined, names)
      assert.equal(replay.ledger, result.ledger)
      const copies = replayPrograms(p)
      retain(join(home, 'audit.json'), { result, replay, copies })
      results.push(result)
      programs += result.tools?.executed ?? 0
      console.log(p.key, result.results[0].reason, result.calls, result.tokens)
      if (selective && i === 5 && plans.length > 6) {
        const pairs = plans
          .slice(0, 6)
          .filter((p) => p.tools === 'selective')
          .flatMap((p) =>
            db
              .events(p.key)
              .flatMap((e) => (e.kind === 'decision' && e.detail.pair ? [e.detail.pair] : [])),
          )
        const expand = mayExpand(pairs)
        retain(join(live, 'gate.json'), { pairs, expand })
        if (!expand) break
      }
      if (
        result.results[0].reason === 'operator_stop' ||
        (!swarm && !selective && !balance && i === 2 && programs === 0)
      )
        break
    } finally {
      for (const session of sessions.values()) session.close()
      retain(join(home, 'events.json'), db.events(p.key))
      retain(join(home, 'status.json'), report(db, p.key))
    }
  }
  if (finish) {
    retain(join(live, 'finish-results.json'), results)
    return { completed: results.length, priorInterruption: true }
  }
  retain(join(live, 'results.json'), results)
  if (
    (swarm || balance ? results.length === plans.length : results.length % 3 === 0) &&
    results.length &&
    !results.some((r) => r.results[0].reason === 'operator_stop')
  ) {
    const summary = swarm
      ? swarm.compare(results)
      : selective
        ? selectiveComparison(results)
        : balance
          ? finalComparison(db, results, timeout)
          : comparison(results)
    retain(join(live, 'comparison.json'), summary)
    return summary
  }
  return { incomplete: true, results }
}
async function main() {
  const [cmd, n, seal, ...extra] = process.argv.slice(swarm || balance || selective ? 3 : 2)
  assert(!extra.length)
  if (cmd === 'status' && !n)
    return status().map(({ decisions, ...r }) => ({ ...r, decisions: decisions.length }))
  if (cmd === 'stop' && !n) {
    assert(runner(db).owner() === study && existsSync(live))
    retain(stop, 'stop')
    return 'stop requested'
  }
  return runner(db).run(study, async () => {
    if (cmd === 'audit' && !n) {
      const manifest = read(manifestPath)
      const sealed = read(join(folder, 'seal-' + hash(manifest) + '.json'))
      assert.equal(hash(manifest), sealed.digest)
      assert.deepEqual(sealed.manifest, manifest)
      if (balance) {
        const prior = await parent(db, timeout)
        assert.deepEqual(manifest.scope.parent, prior.anchor)
        if (finish) {
          const reviewed = await reviewBlock(db, live)
          assert.deepEqual(manifest.scope.review, reviewed.anchor)
          assert.deepEqual(manifest.plans, reviewed.plans.slice(3))
        } else assert.deepEqual(manifest.plans[0].cases[0].cards, prior.cards)
      }
      const results = []
      for (const p of manifest.plans as Plan[]) {
        if (!db.events(p.key).length) break
        const mode = swarm && !report(db, p.key).closed ? 'program-interrupted' : 'closed'
        const verified = await audit(db, p, undefined, inventoryNames(), mode)
        results.push(verified)
        if (verified.interruption)
          assert(
            manifest.plans.every(
              (later: Plan, index: number) =>
                index < results.length || !db.events(later.key).length,
            ),
          )
      }
      return results
    }
    assert(
      (swarm ? n === String(swarm.names.length) : n === (selective ? '2' : '1') || n === '3') &&
        ((cmd === 'rehearse' && !seal) || (cmd === 'start' && seal && !process.env.CI)),
    )
    const manifest = await prepare(Number(n), cmd === 'rehearse'),
      digest = hash(manifest)
    const path = join(folder, 'seal-' + digest + '.json')
    if (cmd === 'rehearse') {
      retain(path, { digest, manifest })
      return {
        digest,
        assignments: manifest.plans.map((p) => p.key),
        limits: swarm ? swarmLimits : limits,
        ...(balance ? { first: manifest.plans[0].limits } : {}),
        controls: manifest.scope.controls.length,
        calls: 0,
      }
    }
    assert(seal === digest && hash(read(path).manifest) === digest, 'Sealed scope changed')
    return start(manifest)
  })
}
try {
  console.log(JSON.stringify(await main(), null, 2))
} finally {
  db.close()
}
