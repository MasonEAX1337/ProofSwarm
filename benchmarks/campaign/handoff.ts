import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { signedIn } from '../../server/adapters.ts'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { runner } from '../../server/campaign/service.ts'
import { environment, hash } from '../../server/campaign/manifest.ts'
import { read, retain, root } from '../../server/campaign/store.ts'
import { capabilityWriter, check, diagnose } from '../../server/campaign/capability-lean.ts'
import {
  adaptiveKey,
  handoffKey,
  earnedTurn,
  conduct,
  inspectHandoff,
  sourcesFor,
  dependency,
  pairSource,
  type Assignment,
} from '../../server/campaign/handoff.ts'
import {
  diagnoseAdaptive,
  history,
  prepareHandoff,
  rehearse,
  termUse,
  upstreamSource,
} from '../../server/campaign/handoff-lean.ts'
import { contestWorker, contestWorkerHash } from '../../server/mathlib.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { inspect } from '../minif2f/verify.ts'

process.umask(0o077)
const adaptive = process.argv[2] === 'adaptive'
const key = adaptive ? adaptiveKey : handoffKey
const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
const lock = runner(db)
const path = join(root, key)
const receipt = join(root, 'receipts', key + '.json')
const preview = (digest: string) => join(root, 'previews', key + '-' + digest + '.json')
const script = (i: number) => join(path, 'attempt-' + (i + 1) + '.lean')
const print = (x: unknown) => console.log(JSON.stringify(x, null, 2))
type Result = ReturnType<typeof inspectHandoff>
function summary(r: Result) {
  const first = r.steps.findIndex((x) => x.check?.ok)
  return {
    key,
    status: r.status,
    target: r.plan.target.id,
    manifest: hash(r.plan),
    ledger: r.digest,
    caps: r.plan.caps,
    elapsedMs: (r.ended ?? Date.now()) - r.started,
    calls: r.calls,
    tokens: r.tokens,
    known: r.known,
    cached: r.cached,
    output: r.output,
    reasoning: r.reasoning,
    ...(adaptive ? { thirdHelperEarned: earnedTurn(r.steps) } : {}),
    turns: r.steps.map(({ answer: a, check: v, replay }, i) => ({
      writer: first < 0 || i <= first ? 'helper' : 'consumer',
      tokens: a.usage?.totalTokens ?? null,
      lines: a.proof?.split('\n').length,
      error: a.issue ?? a.fault,
      accepted: v?.ok,
      errors: v?.errors,
      secondCheck: replay?.ok,
    })),
  }
}
function evidence(r: Result) {
  return {
    ledger: r.digest,
    manifest: hash(r.plan),
    events: hash(db.events(key)),
    report: hash(r),
    sources: sourcesFor(r).map((x) => (x ? sha(x) : null)),
    versions,
    worker: contestWorkerHash,
  }
}
function audit() {
  const r = inspectHandoff(db, key)
  assert(r.ended !== null)
  assert.deepEqual(read(join(path, 'report.json')), r)
  assert.deepEqual(read(join(path, 'events.json')), db.events(key))
  assert.deepEqual(read(receipt), evidence(r))
  const frozen = read(preview(hash(r.plan)))
  assert.deepEqual(frozen.plan, r.plan)
  assert.equal(hash(frozen.controls), r.plan.controls)
  const h = history(adaptive)
  assert.deepEqual(h.target, r.plan.target)
  assert.equal(h.fact, (r.plan as Assignment).fact)
  assert.equal(h.history, r.plan.history)
  if ('helperStatement' in h)
    assert.equal(h.helperStatement, (r.plan as Assignment).helperStatement)
  sourcesFor(r).forEach((code, i) => {
    if (code) assert.equal(readFileSync(script(i), 'utf8'), code)
  })
  return r
}
async function start(args: string[]) {
  const [digest] = args
  assert.deepEqual(args, [digest, '--live', '--accept-reported-metering'])
  assert.match(digest, /^[a-f0-9]{64}$/)
  assert(
    !process.env.CI && !db.events(key).length && !existsSync(path) && !existsSync(receipt),
    'Already bound or live disabled',
  )
  assert(await signedIn(), 'ChatGPT login required')
  const saved = read(preview(digest))
  const { p } = prepareHandoff(adaptive),
    c = saved.controls
  const plan = { ...p, controls: hash(c) }
  assert.equal(hash(plan), digest)
  assert.deepEqual(saved.plan, plan)
  assert(
    c.calls === 0 &&
      (!adaptive || c.prefix?.prefix?.length === 1) &&
      c.original.target === p.target.statementHash &&
      c.helper.target === sha(p.fact) &&
      c.implication.ok &&
      !c.deletion.ok &&
      !c.failed.ok &&
      c.positive.used &&
      !c.negative.used,
  )
  for (const control of [c.original, c.helper])
    assert(control.header.source && !control.deleted.ok && !control.baseline.ok)
  mkdirSync(path, { mode: 0o700 })
  const writer = capabilityWriter(plan)
  try {
    const r = await conduct(db, plan, {
      write: writer.write,
      check,
      diagnose: adaptive ? diagnoseAdaptive : diagnose,
    })
    assert(r.ended !== null)
    retain(join(path, 'report.json'), r)
    retain(join(path, 'events.json'), db.events(key))
    sourcesFor(r).forEach((code, i) => {
      if (code) retain(script(i), code)
    })
    retain(receipt, evidence(r))
  } finally {
    writer.close()
  }
  print(summary(audit()))
}

async function replay() {
  const r = audit(),
    p = r.plan as Assignment
  assert.equal(environment().image, p.environment.image)
  const workers = new Set(
    r.steps.flatMap((s) => [s.check?.worker, s.replay?.worker]).filter(Boolean),
  )
  const fresh = (w: string) => {
    assert(w && !workers.has(w))
    workers.add(w)
  }
  const checks = []
  // Reproduce all checked submissions, including rejected parents.
  for (const [i, s] of r.steps.entries()) {
    if (!s.check) continue
    const v = await check(readFileSync(script(i), 'utf8'))
    fresh(v.worker)
    assert(
      v.source === s.check.source && v.ok === s.check.ok && v.log === s.check.log,
      'Independent replay disagreed',
    )
    checks.push(v)
  }
  const base = { ledger: r.digest, status: r.status, calls: 0, checks }
  const id = join(path, 'replay-' + Date.now() + '.json')
  if (r.status !== 'verified') {
    const timing = adaptive ? { elapsedMs: Date.now() - r.started } : {}
    retain(id, { ...base, ...timing, cooperation: false })
    return print({ ...base, ...timing, checks: checks.length, cooperation: false })
  }
  const helper = r.steps.find((s) => s.check?.ok)!,
    consumer = r.steps.at(-1)!
  assert(
    helper !== consumer &&
      helper.answer.thread !== consumer.answer.thread &&
      helper.replay?.ok &&
      consumer.replay?.ok,
  )
  const lemma = helper.answer.proof!,
    proof = consumer.answer.proof!
  const exact = readFileSync(script(r.steps.length - 1), 'utf8')
  assert.equal(exact, pairSource(p, lemma, proof))
  const blank = await check(pairSource(p, lemma, 'skip'))
  fresh(blank.worker)
  assert(!blank.ok && blank.log.includes('unsolved goals'))
  const { code, meta } = upstreamSource(p, lemma, proof)
  const raw = await contestWorker(code, 180000)
  fresh(raw.worker)
  const upstream = inspect(code, p.target.id, raw)
  assert(upstream.ok, 'Upstream declaration failed')
  retain(join(path, p.target.id + '.lean'), code)
  const term = await termUse(exact)
  fresh(term.worker)
  const without = pairSource(p, undefined, proof)
  const deletion = await check(without)
  fresh(deletion.worker)
  assert.notEqual(deletion.source, consumer.check!.source)
  retain(join(path, 'without-helper.lean'), without)
  const elapsedMs = Date.now() - r.started
  const cooperation = dependency(proof, deletion, term.used)
  const inBudget = elapsedMs <= p.caps.seconds * 1000 && elapsedMs >= r.ended! - r.started
  const result = {
    ...base,
    blank,
    upstream: { ...meta, worker: raw.worker, receipt: upstream.receipt },
    term,
    deletion,
    cooperation,
    inBudget,
    elapsedMs,
  }
  retain(id, result)
  print({
    calls: 0,
    status: r.status,
    ledger: r.digest,
    checks: checks.length,
    upstream: upstream.receipt.source,
    term: term.used,
    acceptedWithoutHelper: deletion.ok,
    cooperation,
    inBudget,
    elapsedMs,
  })
}

try {
  const [cmd, ...args] = process.argv.slice(adaptive ? 3 : 2)
  if (cmd !== 'start') assert.equal(args.length, 0)
  if (cmd === 'status')
    print(db.events(key).length ? summary(inspectHandoff(db, key)) : { key, status: 'unbound' })
  else if (cmd === 'rehearse')
    await lock.run('handoff-controls', async () => {
      assert(!db.events(key).length && !existsSync(path) && !existsSync(receipt))
      const input = prepareHandoff(adaptive),
        controls = await rehearse(input)
      const plan = { ...input.p, controls: hash(controls) }
      assert.deepEqual(input.p, prepareHandoff(adaptive).p)
      const manifest = hash(plan)
      retain(preview(manifest), { plan, controls })
      print({
        key,
        manifest,
        target: plan.target.id,
        fact: plan.fact,
        caps: plan.caps,
        calls: 0,
        environment: plan.environment,
        controls: 'passed',
      })
    })
  else if (cmd === 'start') await lock.run(key, () => start(args))
  else if (cmd === 'audit') print(summary(audit()))
  else if (cmd === 'replay') await lock.run('handoff-replay', replay)
  else throw Error('Expected status, rehearse, start, audit or replay')
} finally {
  db.close()
}
