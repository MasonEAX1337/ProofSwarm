import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readCertificate } from '../server/evaluation.ts'
import { versions } from '../verifier/official/pins.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { byId } from '../server/official.ts'
import { validateGraph, splitGoal } from '../server/decomposition.ts'
import { sha } from '../verifier/official/pins.ts'
import { rank, seal, validate, type Offer } from '../server/campaign/manifest.ts'
import { Campaign, type IO, type Task, Crashed } from '../server/campaign/controller.ts'
import { audit } from '../server/campaign/audit.ts'
import { authorization } from '../server/campaign/access.ts'

const base = byId('OeisA158110.a_0')!
function offer(name: string, goal = '1 < 2 ∧ 3 < 4'): Offer {
  return {
    problem: {
      ...base,
      id: name + '.goal',
      field: 'Known',
      source: name,
      goal: 'theorem goal : ' + goal,
      official: {
        ...base.official!,
        reference: false,
        module: 'FormalConjectures.Test.' + name,
        target: 'type_of% @' + name + '.goal',
      },
    },
    split: 'development',
    prefix: '',
  }
}
const env = { revision: 'stub', cli: 'fixture', model: 'stub', image: 'fixture' }
const packet = rank([offer('Test')])
test('C1 T01 deterministic seeded rank and manifest integrity', () => {
  const pool = [offer('B'), offer('A', '2 < 4'), offer('C', '3 < 5')]
  assert.deepEqual(rank(pool), rank(pool.reverse()))
  const plan = seal(packet, env)
  validate(plan)
  assert.throws(() => validate({ ...plan, environment: { ...env, image: 'changed' } }))
  assert.throws(() => validate(Object.assign({}, plan, { live: true })))
})
test('C1 T02 strict eligibility, family exclusion, duplicate statement and context rejection', () => {
  const ref = offer('Ref', '2 < 4')
  ref.problem.official!.reference = true
  const bad = offer('Bad', '3 < 7')
  bad.problem.official!.module = 'Other'
  const blocked = offer('Family', '5 < 9')
  const sibling = offer('Family', '7 < 9')
  sibling.problem.id = 'Family.variant'
  const items: Offer[] = [
    ref,
    bad,
    { ...blocked, split: 'exposed' },
    sibling,
    { ...offer('Reserved', '3 < 6'), split: 'holdout' },
    { ...offer('Unknown', '4 < 7'), split: 'unknown' },
    { ...offer('Answer', '8 < 9'), prefix: 'theorem secret_answer := by sorry' },
    { ...offer('Placeholder', '9 < 10'), placeholder: true },
  ]
  assert.equal(rank(items).candidates.length, 0)
  assert.equal(rank([...items, offer('One'), offer('Two')]).candidates.length, 1)
  assert(!JSON.stringify(rank(items)).includes('secret_answer'))
})
test('C1 T03 verifier integration exercises positive, incomplete, substitution, axiom and byte controls', () => {
  const code =
    'import ' +
    base.official!.module +
    '\n\nset_option maxHeartbeats 4000000 in\ntheorem OMA.solution : ' +
    base.official!.target +
    ' := by\n  rfl\n'
  const cert = { problem: base.id, code, sha256: sha(code), pins: versions }
  readCertificate(cert)
  assert.throws(() => readCertificate({ ...cert, code: code + ' ' }))
  for (const bad of [
    code.replace(base.official!.target, 'True'),
    code.replace('rfl', 'sorry'),
    code.replace('rfl', 'axiom forged : False'),
  ])
    assert.throws(() => readCertificate({ ...cert, code: bad, sha256: sha(bad) }))
})
function setup(path = ':memory:') {
  let now = 100000
  const ledger = new BudgetLedger(path, () => now)
  const tasks: Task[] = []
  const io: IO = {
    async probe(c) {
      return { eligible: true, graph: true, evidence: sha(c.id) }
    },
    async write(task) {
      tasks.push(task)
      return {
        proof:
          task.key === 'goal' ? (task.role === 'alternative' ? 'assumption' : 'rfl') : 'decide',
        tokens: 200,
      }
    },
    async check(job) {
      const ok = !['rfl', 'assumption'].includes(job.proof)
      return {
        ok,
        code: job.proof,
        log: ok ? 'accepted' : 'unsolved goals\nOMA_AUDIT_' + '0'.repeat(32),
        receipt: { test: true },
        worker: crypto.randomUUID(),
      }
    },
  }
  const engine = new Campaign(ledger, io)
  const plan = seal(packet, env)
  engine.create(plan)
  return { engine, ledger, io, plan, tasks, advance: (n: number) => (now += n) }
}
test('C1 T04 cycle, unreachable and restatement rejected, ill-typed split leaves direct route', async () => {
  const t = offer('Test').problem
  const g = splitGoal(t, 5)!.graph
  for (const edit of ['cycle', 'restatement', 'orphan']) {
    const copy = structuredClone(g)
    if (edit === 'cycle') copy.steps[0].needs = ['h1']
    if (edit === 'restatement') copy.steps[0].statement = '1 < 2 ∧ 3 < 4'
    if (edit === 'orphan') copy.roots = ['h2']
    assert.throws(() => validateGraph(copy, t, 5))
  }
  const h = setup()
  h.io.probe = async () => ({ eligible: true, graph: false, evidence: 'bad type' })
  await h.engine.drive()
  assert(h.tasks.length && h.tasks.every((x) => x.key === 'goal'))
})
test('C1 T05 direct and composed wins earn exactly one final after replay', async () => {
  for (const direct of [false, true]) {
    const h = setup()
    if (direct) h.io.write = async () => ({ proof: 'decide', tokens: 200 })
    const r = await h.engine.drive()
    assert.equal(r.status, 'verified_in_budget')
    assert.equal(r.calls, 3)
    assert.equal(r.checks.filter((c) => c.key === 'goal' && c.ok).length, 2)
    assert.equal(
      r.checks.some((c) => c.role === 'compose'),
      !direct,
    )
    assert.equal(r.solved, 1)
    assert.equal(audit(h.ledger, r).solved, 1)
  }
})
test('C1 T06 useful handoff, duplicate pruned despite changing nonce, bounded charges', async () => {
  const h = setup()
  h.io.probe = async () => ({ eligible: true, graph: false, evidence: 'direct' })
  let n = 0
  const verify = h.io.check
  h.io.check = async (job, ...args) => ({
    ...(await verify(job, ...args)),
    log: 'unsolved goals\nOMA_AUDIT_' + String(++n).padStart(32, '0'),
  })
  const r = await h.engine.drive()
  assert.equal(r.status, 'stopped_with_evidence')
  assert.equal(audit(h.ledger, r).solved, 0)
  assert(h.tasks.some((t) => t.prompt.includes('unsolved goals') && t.prompt.includes('rfl')))
  assert(r.calls < 6 && r.calls > 2)
  assert.equal(r.tokens, r.calls * 200)
  assert.equal(r.solved, 0)
})
test('C1 T07 changing a helper verdict changes the next action', async () => {
  const h = setup()
  const verify = h.io.check
  h.io.check = (job, ...args) =>
    verify(job.key === 'h2' && job.slot === 3 ? { ...job, proof: 'rfl' } : job, ...args)
  const r = await h.engine.drive()
  assert.equal(h.tasks[3].key, 'h2')
  assert(
    r.checks.findIndex((x) => x.role === 'compose') >
      r.checks.findIndex((x) => x.key === 'h2' && x.ok),
  )
  assert.equal(r.status, 'verified_in_budget')
})
test('C1 T08 wave inputs frozen, completion order immaterial, competing ownership fails', async () => {
  for (const sign of [1, -1]) {
    const h = setup()
    let count = 0,
      max = 0
    const write = h.io.write
    h.io.write = async (task, ...args) => {
      max = Math.max(max, ++count)
      await new Promise((r) => setTimeout(r, 10 + sign * task.slot * 2))
      count--
      return write(task, ...args)
    }
    const running = h.engine.drive()
    await assert.rejects(new Campaign(h.ledger, h.io).drive())
    const r = await running
    assert.equal(max, 3)
    assert.deepEqual(
      r.checks.map((x) => x.key),
      ['goal', 'h1', 'h2', 'goal', 'goal'],
    )
    assert(h.tasks.every((t) => !t.prompt.includes('unsolved goals')))
    assert.throws(() => h.engine.create(h.plan))
  }
})
test('C1 T09 preserve a single final opportunity, no late verification credit', async () => {
  const h = setup()
  h.advance(650000)
  const write = h.io.write
  h.io.write = (...args) => {
    h.advance(50000)
    return write(...args)
  }
  const r = await h.engine.drive()
  assert.equal(r.calls, 1)
  const short = setup()
  short.advance(1100000)
  assert.equal((await short.engine.drive()).calls, 0)
  const late = setup()
  const check = late.io.check
  late.io.check = async (job, ...args) => {
    if (job.role === 'replay') late.advance(1201000)
    return check(job, ...args)
  }
  assert.equal((await late.engine.drive()).solved, 0)
})
test('C1 T10 provider, missing usage, overrun, malformed output, setting change', async () => {
  for (const fault of ['provider', 'meter', 'overrun', 'format', 'settings']) {
    const h = setup()
    h.io.write = async () => ({
      tokens: fault === 'meter' ? null : fault === 'overrun' ? 50000 : 100,
      error: fault,
    })
    const r = await h.engine.drive()
    assert.equal(r.solved, 0)
    assert.equal(r.calls, 3)
    assert.equal(r.tokens, fault === 'meter' ? null : fault === 'overrun' ? 150000 : 300)
    assert(!r.status.startsWith('verified'))
  }
})
test('C1 T11 restart at durable boundaries cannot duplicate writer calls', async () => {
  for (const point of ['before_dispatch', 'reserved', 'persisted', 'settled', 'replay']) {
    const h = setup()
    h.io.checkpoint = (at) => {
      if (point === at) throw new Crashed()
    }
    await assert.rejects(h.engine.drive(), Crashed)
    delete h.io.checkpoint
    const resumed = new Campaign(h.ledger, h.io)
    const r = await resumed.drive()
    assert.equal(r.calls, 3)
    assert.equal(h.tasks.length, point === 'reserved' ? 0 : 3)
    assert.equal(r.status, point === 'reserved' ? 'interrupted' : 'verified_in_budget')
  }
  for (const delta of [-500, 1201000]) {
    const h = setup()
    h.engine.control('pause')
    assert.equal((await h.engine.drive()).status, 'paused')
    h.advance(delta)
    assert.equal((await h.engine.drive()).solved, 0)
    assert.equal(h.tasks.length, 0)
  }
})
test('C1 T12 empty pool, all malformed, unavailable verifier and rejected theorem stay distinct', async () => {
  const h = setup()
  h.io.check = async () => {
    throw Error('worker unavailable')
  }
  assert.equal((await h.engine.drive()).status, 'invalid_run')
  const bad = setup()
  bad.io.write = async () => ({ tokens: 100, error: 'format' })
  assert.equal((await bad.engine.drive()).status, 'invalid_run')
  const empty = setup()
  empty.io.probe = async () => ({ eligible: false, graph: false, evidence: 'unusable' })
  assert.equal((await empty.engine.drive()).status, 'blocked_preflight')
  assert.equal(empty.tasks.length, 0)
})
test('C1 T13 detect changed report, source, ledger links, dependencies and final evidence', async () => {
  const h = setup()
  const r = await h.engine.drive()
  for (const change of ['tokens', 'parent', 'source', 'dependency', 'receipt']) {
    const edited = structuredClone(r)
    if (change === 'tokens') edited.tokens = 0
    if (change === 'parent') edited.digest = sha('changed')
    if (change === 'source') edited.checks.at(-1)!.code += 'sorry'
    if (change === 'dependency') edited.checks.at(-1)!.dependencies = []
    if (change === 'receipt') edited.checks.at(-1)!.receipt = {}
    assert.throws(() => audit(h.ledger, edited))
  }
})
test('C1 T13 reconstruct a closed ledger without login or provider in a separate process', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ps-campaign-test-'))
  try {
    const path = join(dir, 'events.sqlite')
    const h = setup(path)
    const r = await h.engine.drive()
    h.ledger.close()
    const result = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        [
          "import {BudgetLedger} from './server/forecast/ledger.ts'",
          "import {audit} from './server/campaign/audit.ts'",
          'const db=new BudgetLedger(process.argv[1])',
          'console.log(audit(db,JSON.parse(process.argv[2])).digest)',
        ].join('\n'),
        path,
        JSON.stringify(r),
      ],
      { env: { HOME: dir, PATH: '' }, encoding: 'utf8' },
    )
    assert.equal(result.trim(), r.digest)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
test('C1 T14 pause and stop during a wave drain the same reservations; no manual edit or duplicate start', async () => {
  const h = setup()
  assert.throws(() =>
    authorization(
      { digest: h.plan.digest, live: true, acceptReportedMetering: true, key: 'x', proof: 'rfl' },
      h.plan,
    ),
  )
  const write = h.io.write
  h.io.write = async (t, ...args) => {
    if (t.slot === 1) h.engine.control('pause')
    return write(t, ...args)
  }
  assert.equal((await h.engine.drive()).status, 'paused')
  h.engine.control('stop')
  assert.equal((await h.engine.drive()).status, 'operator_stopped')
  assert.equal(h.tasks.length, 3)
})
test('C1 T15 explicit consent, valid manifest and no writer by default', () => {
  const { plan } = setup()
  for (const input of [
    {},
    { digest: plan.digest, live: true },
    { digest: sha('wrong'), key: 'first', live: true, acceptReportedMetering: true },
  ])
    assert.throws(() => authorization(input, plan))
})
