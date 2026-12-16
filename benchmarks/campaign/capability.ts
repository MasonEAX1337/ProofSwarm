import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { signedIn } from '../../server/adapters.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { environment, hash } from '../../server/campaign/manifest.ts'
import { read, retain, root } from '../../server/campaign/store.ts'
import { runner } from '../../server/campaign/service.ts'
import {
  allowance,
  drive,
  key as singleKey,
  reconstruct,
  render,
  type Plan,
} from '../../server/campaign/capability.ts'
import {
  capabilityWriter,
  check,
  controls,
  diagnose,
  prepare,
  prospectiveSelection,
} from '../../server/campaign/capability-lean.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { contestWorker, contestWorkerHash } from '../../server/mathlib.ts'

import { batchId, past } from '../../server/campaign/scaling.ts'
import {
  challengeKey,
  challengePlan,
  challengeSelection,
  dependencyControls,
  lostDependency,
} from '../../server/campaign/challenge.ts'
import { putnamOriginal } from '../minif2f/escalation-panel.ts'
import { inspect } from '../minif2f/verify.ts'

const challenge = process.argv[2] === 'challenge'
const key = challenge ? challengeKey : singleKey
const makePlan = (tier: string) => (challenge ? challengePlan(db, tier) : prepare(tier))

const dir = join(root, key)
const receipt = join(root, 'receipts', key + '.json')
const path = (digest: string) => join(root, 'previews', key + '-' + digest + '.json')
const proofFile = join(dir, 'proof.lean')
type Result = ReturnType<typeof reconstruct>
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))
function summary(r: Result) {
  return {
    id: key,
    ...(challenge
      ? { pastSmall: past(db, key, r, 'small'), pastStandard: past(db, key, r, 'standard') }
      : {}),
    target: r.plan.target.id,
    status: r.status,
    caps: r.plan.caps,
    calls: r.calls,
    tokens: r.tokens,
    cached: r.cached,
    output: r.output,
    reasoning: r.reasoning,
    elapsedMs: (r.ended ?? Date.now()) - r.started,
    checks: r.steps.map((s) => ({
      result: s.check?.ok
        ? 'accepted'
        : s.check
          ? 'rejected'
          : (s.answer.issue ?? s.answer.fault ?? 'duplicate'),
      errors: s.check?.errors,
      facts: s.feedback?.progress?.facts,
      steps: s.feedback?.progress?.steps,
      signatures: s.feedback?.signatures.length,
      replay: s.replay?.ok,
    })),
    digest: r.digest,
  }
}
function evidence(r: Result) {
  const source =
    r.status === 'verified' ? render(r.plan.target, r.steps.at(-1)!.answer.proof!) : null
  return {
    ledger: r.digest,
    plan: hash(r.plan),
    report: hash(r),
    source: source ? sha(source) : null,
    pins: versions,
    worker: contestWorkerHash,
  }
}
function archive(db: BudgetLedger, r: Result) {
  assert(r.ended !== null)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  mkdirSync(join(root, 'receipts'), { recursive: true, mode: 0o700 })
  retain(join(dir, 'report.json'), r)
  retain(join(dir, 'events.json'), db.events(key))
  if (r.status === 'verified')
    retain(proofFile, render(r.plan.target, r.steps.at(-1)!.answer.proof!))
  retain(receipt, evidence(r))
}
function audit(db: BudgetLedger) {
  const r = reconstruct(db, key)
  assert(r.ended !== null)
  assert.deepEqual(read(join(dir, 'report.json')), r)
  assert.deepEqual(read(join(dir, 'events.json')), db.events(key))
  assert.deepEqual(evidence(r), read(receipt))
  const s = challenge ? challengeSelection(db) : prospectiveSelection()
  assert.deepEqual(s.target, r.plan.target)
  assert.equal(s.history, r.plan.history)
  const sealed = read(path(hash(r.plan)))
  assert.deepEqual(sealed.plan, r.plan)
  assert.equal(sealed.controls.target, r.plan.target.statementHash)
  assert.equal(hash(sealed.controls), r.plan.controls)
  if (r.status === 'verified') assert.equal(sha(readFileSync(proofFile)), evidence(r).source)
  return r
}

async function start(db: BudgetLedger, plan: Plan) {
  assert(
    !db.events(key).length &&
      (challenge ? !existsSync(dir) : !db.events(batchId).length) &&
      !existsSync(receipt),
    'Allowance already bound',
  )
  assert(!process.env.CI && (await signedIn()), 'ChatGPT login required')
  if (challenge) mkdirSync(dir, { mode: 0o700 })
  const writer = capabilityWriter(plan)
  try {
    const r = await drive(db, plan, { write: writer.write, check, diagnose }, key)
    archive(db, r)
    print(summary(audit(db)))
  } finally {
    writer.close()
  }
}
async function replay(db: BudgetLedger) {
  const r = audit(db)
  if (challenge && r.status !== 'verified') {
    assert.equal(r.plan.environment.image, environment().image)
    const last = r.steps.findLast((s) => s.check && !s.check.ok)
    if (!last) return print({ calls: 0, status: r.status, replayed: 'no checked rejection' })
    const v = await check(render(r.plan.target, last.answer.proof!))
    assert(
      !v.ok &&
        v.source === last.check!.source &&
        v.log === last.check!.log &&
        v.worker !== last.check!.worker,
    )
    retain(join(dir, 'rejection-' + v.worker + '.json'), {
      calls: 0,
      digest: r.digest,
      verification: v,
    })
    return print({ calls: 0, status: r.status, replayed: 'last rejection' })
  }
  assert.equal(r.status, 'verified', 'No verified source')
  assert.equal(r.plan.environment.image, environment().image)
  const file = readFileSync(proofFile, 'utf8')
  const v = await check(file)
  const final = r.steps.at(-1)!
  assert(v.ok && v.source === final.check?.source && v.log === final.check.log)
  const deletion = await check(render(r.plan.target, 'skip'))
  assert(!deletion.ok && deletion.log.includes('unsolved goals'))
  const workers = [
    ...r.steps.flatMap((s) => [s.check?.worker, s.replay?.worker]).filter(Boolean),
    v.worker,
    deletion.worker,
  ]
  assert.equal(new Set(workers).size, workers.length)
  if (challenge) {
    const t = r.plan.target
    const { source, ...upstream } = putnamOriginal(t, final.answer.proof!)
    const raw = await contestWorker(source, 180000)
    const full = inspect(source, t.id, raw)
    assert(full.ok && !workers.includes(raw.worker))
    retain(join(dir, t.id + '.lean'), source)
    const dependencies = []
    for (const { name, lines, proof } of dependencyControls(final.answer.proof!)) {
      const code = render(t, proof)
      assert.notEqual(code, file)
      const ablated = await check(code)
      const required = lostDependency(name, ablated.ok, ablated.diagnostic ?? '')
      dependencies.push({ name, lines, required, ablated })
      if (dependencies.filter((x) => x.required).length >= 2) break
    }
    workers.push(raw.worker, ...dependencies.map((x) => x.ablated.worker))
    assert.equal(new Set(workers).size, workers.length)
    const evidence = {
      digest: r.digest,
      calls: 0,
      verification: v,
      deletion,
      upstream,
      worker: raw.worker,
      original: full.receipt,
      dependencies,
    }
    retain(join(dir, 'replay-' + v.worker + '.json'), evidence)
    return print({
      digest: r.digest,
      calls: 0,
      upstream: full.receipt.source,
      independentlyVerified: true,
      requiredLocalFacts: dependencies.filter((x) => x.required).map((x) => x.name),
      cooperation: false,
    })
  }
  const result = { digest: r.digest, calls: 0, verification: v, deletion }
  retain(join(dir, 'replay-' + v.worker + '.json'), result)
  print(result)
}

process.umask(0o077)
const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
const lock = runner(db)
const [cmd, ...args] = process.argv.slice(challenge ? 3 : 2)
try {
  if (cmd === 'rehearse') {
    assert.equal(args.length, 1)
    const p = makePlan(args[0])
    const v = await lock.run('capability-controls', () => controls(p.target))
    const plan = { ...p, controls: hash(v) }
    mkdirSync(join(root, 'previews'), { recursive: true, mode: 0o700 })
    retain(path(hash(plan)), { plan, controls: v })
    print({
      calls: 0,
      key,
      target: p.target.id,
      statement: p.target.statement,
      model: p.environment.model,
      effort: 'xhigh',
      caps: p.caps,
      checkpoint: 100000,
      manifest: hash(plan),
      controls: 'passed',
    })
  } else if (cmd === 'start') {
    const [tier, digest] = args
    assert.deepEqual(args, [tier, digest, '--live', '--accept-reported-metering'])
    assert.match(digest, /^[a-f0-9]{64}$/)
    const sealed = read(path(digest))
    assert.deepEqual(sealed.plan.caps, allowance(tier))
    const plan = { ...makePlan(tier), controls: hash(sealed.controls) }
    assert.equal(hash(plan), digest)
    assert.deepEqual(sealed.plan, plan)
    assert(
      sealed.controls.target === plan.target.statementHash &&
        sealed.controls.calls === 0 &&
        !sealed.controls.deleted.ok &&
        !sealed.controls.baseline.ok &&
        sealed.controls.header.source,
    )
    await lock.run(key, () => start(db, plan))
  } else {
    assert(!args.length)
    if (cmd === 'status')
      print(
        db.events(key).length
          ? summary(reconstruct(db, key))
          : { key, status: 'unbound', calls: 0 },
      )
    else if (cmd === 'audit') print(summary(audit(db)))
    else if (cmd === 'replay') await lock.run('capability-replay', () => replay(db))
    else throw Error('Expected rehearse, start, status, audit or replay')
  }
} finally {
  db.close()
}
