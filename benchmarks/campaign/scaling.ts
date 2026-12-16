import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { signedIn } from '../../server/adapters.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { environment, hash } from '../../server/campaign/manifest.ts'
import { runner } from '../../server/campaign/service.ts'
import { retain, root, read } from '../../server/campaign/store.ts'
import {
  batchId,
  executeBatch,
  readBatch,
  schedule,
  summarize,
  type Batch,
} from '../../server/campaign/scaling.ts'
import { render, key } from '../../server/campaign/capability.ts'
import {
  capabilityWriter,
  check,
  controls,
  diagnose,
  scalingPlans,
} from '../../server/campaign/capability-lean.ts'
import { contestWorker } from '../../server/mathlib.ts'
import { sha } from '../../verifier/official/pins.ts'
import { putnamOriginal } from '../minif2f/escalation-panel.ts'
import { inspect } from '../minif2f/verify.ts'

const folder = join(root, batchId)
const receipt = join(root, 'receipts', batchId + '.json')
const preview = (digest: string) => join(root, 'previews', batchId + '-' + digest + '.json')
type Control = Awaited<ReturnType<typeof controls>>
type Report = ReturnType<typeof readBatch>
const print = (v: unknown) => console.log(JSON.stringify(v, null, 2))

function bind(plans: ReturnType<typeof scalingPlans>, tests: Control[]) {
  assert.equal(tests.length, 3)
  return schedule(
    plans.map((p, i) => {
      const v = tests[i]
      assert(v.calls === 0 && v.target === p.target.statementHash && v.header.source)
      assert(
        !v.deleted.ok &&
          v.deleted.log.includes('unsolved goals') &&
          !v.baseline.ok &&
          v.baseline.errors > 0,
      )
      assert.equal(v.deleted.source, sha(render(p.target, 'skip')))
      assert.equal(
        v.baseline.source,
        sha(render(p.target, 'first | solve | aesop | solve | grind')),
      )
      return { ...p, controls: hash(v) }
    }),
  )
}
function sealed(digest: string) {
  assert.match(digest, /^[0-9a-f]{64}$/)
  const data = read(preview(digest))
  assert.equal(hash(data.batch), digest)
  assert.deepEqual(data.batch, bind(scalingPlans(), data.tests))
  return data.batch as Batch
}
async function rehearse() {
  const plans = scalingPlans()
  const tests: Control[] = []
  for (const p of plans) tests.push(await controls(p.target))
  const batch = bind(plans, tests)
  const manifest = hash(batch)
  mkdirSync(join(root, 'previews'), { recursive: true, mode: 0o700 })
  retain(preview(manifest), { batch, tests })
  print({
    calls: 0,
    manifest,
    limits: batch.limits,
    controls: tests.length,
    lanes: batch.lanes.map((l) => ({ target: l[0].plan.target.id, order: l.map((c) => c.tier) })),
  })
}
function evidence(report: Report, save: boolean) {
  assert(report.ended !== null)
  const files: Record<string, string> = {}
  function file(name: string, text: string) {
    const path = join(folder, name)
    if (save) retain(path, text)
    assert.equal(readFileSync(path, 'utf8'), text)
    files[name] = sha(text)
  }
  file('report.json', JSON.stringify(report, null, 2) + '\n')
  file('summary.json', JSON.stringify(summarize(report), null, 2) + '\n')
  for (const { id, r } of report.runs) {
    const events = db.events(id)
    file(id + '.json', JSON.stringify(events, null, 2) + '\n')
    if (r.status === 'verified') {
      const source = render(r.plan.target, r.steps.at(-1)!.answer.proof!)
      assert.equal(sha(source), r.steps.at(-1)!.replay?.source)
      file(id + '.lean', source)
    }
  }
  const proof = { manifest: hash(report.batch), ledger: db.events(batchId).at(-1)!.digest, files }
  if (save) retain(receipt, proof)
  assert.deepEqual(read(receipt), proof)
}
function audit() {
  const report = readBatch(db)
  evidence(report, false)
  const { batch, tests } = read(preview(hash(report.batch)))
  assert.deepEqual(batch, report.batch)
  assert.deepEqual(
    batch,
    bind(
      report.batch.lanes.map((l) => l[0].plan),
      tests,
    ),
  )
  return report
}
async function start(digest: string) {
  assert(!process.env.CI && !existsSync(receipt) && !existsSync(folder))
  assert(!db.events(key).length && !db.events(batchId).length)
  const batch = sealed(digest)
  assert(await signedIn(), 'ChatGPT sign-in required')
  mkdirSync(join(root, 'receipts'), { recursive: true, mode: 0o700 })
  mkdirSync(folder, { mode: 0o700 })
  const r = await executeBatch(db, batch, (c, admit) => capabilityWriter(c.plan, admit), {
    check,
    diagnose,
  })
  evidence(r, true)
  print(summarize(audit()))
  if (r.halt) process.exitCode = 1
}
async function replay() {
  const r = audit()
  assert.equal(r.batch.lanes[0][0].plan.environment.image, environment().image)
  const workers = new Set(
    r.runs.flatMap(({ r }) =>
      r.steps.flatMap((s) => [s.check?.worker, s.replay?.worker].filter(Boolean)),
    ),
  )
  const proofs = []
  for (const { id, r: run } of r.runs) {
    if (run.status !== 'verified') continue
    const target = run.plan.target
    const checked = run.steps.at(-1)!
    const source = readFileSync(join(folder, id + '.lean'), 'utf8')
    const verification = await check(source)
    assert(
      verification.ok &&
        verification.source === checked.check?.source &&
        verification.log === checked.check.log,
    )
    const deletion = await check(render(target, 'skip'))
    assert(!deletion.ok && deletion.log.includes('unsolved goals'))
    const { source: original, ...upstream } = putnamOriginal(target, checked.answer.proof!)
    const raw = await contestWorker(original, 180000)
    const inspected = inspect(original, target.id, raw)
    assert(inspected.ok)
    for (const name of [verification.worker, deletion.worker, raw.worker]) {
      assert(name && !workers.has(name))
      workers.add(name)
    }
    retain(join(folder, id + '-original.lean'), original)
    proofs.push({
      id,
      ledger: run.digest,
      verification,
      deletion,
      upstream,
      original: inspected.receipt,
      worker: raw.worker,
    })
  }
  const record = { manifest: hash(r.batch), calls: 0, proofs }
  retain(join(folder, 'replay-' + hash(record) + '.json'), record)
  print({ calls: 0, independentlyVerified: proofs.map((p) => p.id), receipt: hash(record) })
}
process.umask(0o077)
const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
const lock = runner(db)
const [cmd, ...args] = process.argv.slice(2)
try {
  if (cmd === 'start') {
    assert.deepEqual(args, [args[0], '--live', '--accept-reported-metering'])
    await lock.run(batchId, () => start(args[0]))
  } else {
    assert.equal(args.length, 0)
    if (cmd === 'status')
      print(
        db.events(batchId).length
          ? summarize(readBatch(db))
          : { id: batchId, status: 'unbound', calls: 0 },
      )
    else if (cmd === 'rehearse') await lock.run(batchId + '-controls', rehearse)
    else if (cmd === 'audit') print(summarize(audit()))
    else if (cmd === 'replay') await lock.run(batchId + '-replay', replay)
    else throw Error('Expected status, rehearse, start, audit or replay')
  }
} finally {
  db.close()
}
