import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { signedIn } from '../../server/adapters.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { runner } from '../../server/campaign/service.ts'
import { environment, hash } from '../../server/campaign/manifest.ts'
import { read, retain, root } from '../../server/campaign/store.ts'
import { check, controls } from '../../server/campaign/capability-lean.ts'
import {
  key,
  compare,
  auditTrial,
  progress,
  type TrialPlan,
  type ReviewInput,
} from '../../server/campaign/comparison.ts'
import {
  independent,
  liveIO,
  original,
  prepare,
  selection,
} from '../../server/campaign/comparison-lean.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { screen, controls as splitControls } from './decomposition.ts'
import { integration } from './comparison-control.ts'

process.umask(0o077)
const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
const lock = runner(db)
const dir = join(root, key),
  receipt = join(root, 'receipts', key + '.json')
const preview = (digest: string) => join(root, 'previews', key + '-' + digest + '.json')
function unused() {
  assert(!db.events(key).length && !existsSync(receipt) && !existsSync(dir), 'Already bound')
}
async function rehearse() {
  unused()
  const p = prepare(db)
  const headers = await controls(p.target)
  const archive = await screen(db),
    synthetic = await splitControls()
  const path = await integration()
  assert.deepEqual(prepare(db), p)
  const evidence = { versions, calls: 0, headers, archive, synthetic, path }
  const plan = { ...p, controls: hash(evidence) }
  const manifest = hash(plan)
  retain(preview(manifest), { plan, evidence })
  return {
    key,
    manifest,
    calls: 0,
    target: p.target.id,
    inventory: p.inventory,
    caps: p.caps,
    environment: p.environment,
    screen: archive.map((x) => [x.id, x.result?.qualified ?? false, x.ms]),
    path,
  }
}
function files() {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((n) => n.endsWith('.lean') || n.endsWith('.json'))
    .sort()
    .map((n) => [n, sha(readFileSync(join(dir, n)))])
}
async function audit() {
  const r = await auditTrial(db, original)
  const saved = read(receipt)
  const status = progress(db)
  assert('manifest' in status)
  assert.deepEqual(read(join(dir, 'events.json')), db.events(key))
  assert.deepEqual(read(join(dir, 'report.json')), status)
  assert.deepEqual(saved, { manifest: status.manifest, ledger: r.ledger, files: files() })
  const frozen = read(preview(saved.manifest))
  const head = db.events(key)[0]
  assert(head.kind === 'decision')
  assert.deepEqual(frozen.plan, head.detail.plan)
  assert.equal(hash(frozen.evidence), frozen.plan.controls)
  const h = selection(db)
  assert.equal(frozen.plan.history, h.history)
  assert.deepEqual(frozen.plan.target, h.target)
  return status
}
async function start(args: string[]) {
  const [digest] = args
  assert.deepEqual(args, [digest, '--live', '--accept-reported-metering'])
  assert.match(digest, /^[0-9a-f]{64}$/)
  unused()
  assert(!process.env.CI && (await signedIn()), 'ChatGPT login required')
  const { plan, evidence } = read(preview(digest)) as { plan: TrialPlan; evidence: any }
  assert.deepEqual(plan, { ...prepare(db), controls: hash(evidence) })
  assert.equal(hash(plan), digest)
  assert(
    evidence.calls === 0 &&
      evidence.headers.target === plan.target.statementHash &&
      !evidence.headers.baseline.ok &&
      !evidence.headers.deleted.ok &&
      evidence.path.synthetic &&
      evidence.path.peak === 2 &&
      evidence.synthetic.planned.qualified &&
      evidence.archive.length === 10 &&
      evidence.archive.some((x: { result?: { qualified: boolean } }) => x.result?.qualified),
  )
  mkdirSync(dir, { mode: 0o700 })
  const live = liveIO(plan, dir)
  try {
    const r = await compare(db, plan, live.io)
    const status = progress(db)
    retain(join(dir, 'events.json'), db.events(key))
    retain(join(dir, 'report.json'), status)
    retain(receipt, { manifest: digest, ledger: r.ledger, files: files() })
  } finally {
    live.close()
  }
  return audit()
}
async function replay() {
  const status = await audit()
  const plan = read(preview(status.manifest!)).plan
  assert.equal(environment().image, plan.environment.image)
  const results = []
  const rerun = independent(dir)
  for (const event of db.events(key)) {
    if (event.kind !== 'decision') continue
    const { kind, input, data } = event.detail
    if (kind === 'check' && data) {
      const old = data as Awaited<ReturnType<typeof check>>
      const code = readFileSync(join(dir, 'sources', old.source + '.lean'), 'utf8')
      assert.equal(hash(code), input)
      const v = await check(code)
      assert(
        v.worker !== old.worker && v.source === old.source && v.log === old.log && v.ok === old.ok,
      )
      results.push(v)
    }
    if (kind === 'review' && data) {
      const x = read(join(dir, 'review-' + input + '.json')) as ReviewInput
      assert.equal(hash(x), input)
      const v = await rerun(x)
      const strip = (o: unknown) =>
        JSON.parse(JSON.stringify(o, (k, v) => (k === 'worker' ? undefined : v)))
      assert.deepEqual(strip(v), strip(data))
      results.push(v)
    }
  }
  const record = { ledger: status.ledger, calls: 0, results }
  retain(join(root, 'checks', key + '-replay-' + hash(record) + '.json'), record)
  return { key, calls: 0, status: status.status, checked: results.length, replay: hash(record) }
}
try {
  const [cmd, ...args] = process.argv.slice(2)
  if (cmd !== 'start') assert(!args.length)
  const result =
    cmd === 'status'
      ? progress(db)
      : cmd === 'audit'
        ? await audit()
        : await lock.run(key, async () => {
            if (cmd === 'rehearse') return rehearse()
            if (cmd === 'start') return start(args)
            if (cmd === 'replay') return replay()
            throw Error('Expected status, rehearse, start, audit or replay')
          })
  console.log(JSON.stringify(result, null, 2))
} finally {
  db.close()
}
