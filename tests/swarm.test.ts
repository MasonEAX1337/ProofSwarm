import {
  replication,
  swarmStudy,
  swarmAssignments,
  swarmOrder,
  swarmNames,
  swarmComparison,
  swarmLimits,
} from '../benchmarks/campaign/swarm.ts'
import { lanesFor, peerSystem, reservation } from '../server/campaign/swarm.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { conduct, audit, type Plan, type IO } from '../server/campaign/director.ts'
import { formatSchema, model } from '../benchmarks/minif2f/threads.ts'
import { sha } from '../verifier/official/pins.ts'

const target = {
  id: 'toy',
  module: 'Toy',
  decl: 'Toy.original',
  goal: 'True',
  context: '',
  family: 'toy',
  difficulty: 1,
}
const action = (kind: string, fields = {}) => ({
  action: kind,
  program: '',
  proof: '',
  facts: [],
  finding: 'test',
  uses: [],
  obligation: '',
  ...fields,
})
const search = action('program', { program: 'print([7])' })
const proof = action('proof', { proof: 'trivial' })
const stop = action('stop')
function fixture(strategy: 'swarm' | 'solo' | 'independent', replies: unknown[]) {
  const db = new BudgetLedger(':memory:', () => 1000)
  const limits = { calls: replies.length, tokens: 65000 * replies.length, seconds: 21600 }
  const plan: Plan = {
    protocol: 'phase-aware-v1',
    peers: strategy,
    key: 'fixture',
    limits,
    total: limits,
    cases: [{ target, cards: [] }],
    pins: {},
  }
  const prompts: string[] = [],
    lanes: string[] = [],
    events: string[] = []
  let workers = 0
  const io: IO = {
    async ask(format, prompt, _, lane) {
      assert.equal(format, 'peer')
      assert(lane)
      lanes.push(lane)
      events.push(lane)
      prompts.push(prompt)
      const n = lanes.filter((l) => l === lane).length
      const usage = (k: number) => ({
        inputTokens: k * 80,
        cachedInputTokens: k * 10,
        outputTokens: k * 20,
        reasoningOutputTokens: k * 12,
        totalTokens: k * 100,
      })
      return {
        model,
        effort: 'xhigh',
        thread: sha(lane),
        turn: sha('turn' + prompts.length),
        schema: sha(JSON.stringify(formatSchema(format))),
        response: JSON.stringify(replies.shift()),
        usage: usage(1),
        cumulative: usage(n),
      }
    },
    program(code) {
      events.push('run')
      return {
        source: sha(code),
        worker: 'sandbox' + ++workers,
        status: 'data',
        data: [71492],
        ms: 4,
      }
    },
    async check(q) {
      events.push('lean')
      const ok = q.code.includes('trivial')
      return {
        source: sha(q.code),
        ok,
        worker: 'check' + ++workers,
        log: ok ? 'checked' : 'unsolved goals',
      }
    },
  }
  return { db, plan, io, prompts, events, lanes }
}

const note = action('note', { finding: 'check parity' })
for (const method of ['swarm', 'independent'] as const)
  test(
    method + ' keeps four histories, charges the winning wave and respects visibility',
    async () => {
      const { db, plan, io, prompts, events, lanes } = fixture(method, [
        search,
        action('proof', { proof: 'exact bad' }),
        note,
        note,
        note,
        action('read', { obligation: 'w2' }),
        action('read', { obligation: 'w2' }),
        stop,
        proof,
        note,
        note,
      ])
      const r = await conduct(db, plan, io)
      assert.equal(new Set(lanes.slice(0, 4)).size, 4)
      assert.deepEqual(events.slice(0, 4), lanes.slice(0, 4))
      assert.deepEqual(lanes.slice(4, 8), lanes.slice(0, 4))
      assert.deepEqual(lanes.slice(8), lanes.slice(0, 3))
      assert.doesNotMatch(prompts[1], /71492/)
      assert.match(prompts[4], /71492/)
      assert.equal(prompts[5].includes('71492'), method === 'swarm')
      assert.match(prompts[5], /unsolved goals/)
      assert.doesNotMatch(prompts[8], /71492|exact bad/)
      assert.match(prompts[9], /exact bad/)
      assert.equal(prompts[10].includes('exact bad'), method === 'swarm')
      assert.equal(r.calls, 11)
      assert.equal(r.directors, 0)
      assert.equal(r.results[0].reason, 'verified')
      assert.equal(r.results[0].cooperation, false)
      assert.equal((await audit(db, plan)).ledger, r.ledger)
      db.close()
    },
  )
test('solo retains feedback and cannot delegate or cite future work', async () => {
  const { db, plan, io, prompts, lanes } = fixture('solo', [
    action('delegate'),
    action('proof', { proof: 'trivial', uses: ['w4'] }),
    search,
    proof,
  ])
  const r = await conduct(db, plan, io)
  assert.equal(new Set(lanes).size, 1)
  assert.equal(r.calls, 4)
  assert.match(prompts[3], /71492/)
  assert.equal((await audit(db, plan)).ledger, r.ledger)
  db.close()
})
const paired = action('decompose', {
  facts: ['1 = (1 : Nat)', '2 = (2 : Nat)'],
  proof: 'have := psFact1; have := psFact2; trivial',
  obligation: '',
  finding: 'These two independent branches can be worked simultaneously.',
})
const branch = (i: number) =>
  action('lemma', { obligation: 'w1.' + i, uses: ['w1.' + i], proof: 'rfl' })
test('peers can independently complete a shared split with checked dependencies', async () => {
  const { db, plan, io, prompts } = fixture('swarm', [
    paired,
    note,
    note,
    note,
    note,
    branch(1),
    branch(2),
    stop,
  ])
  let n = 0
  io.check = async (q) => {
    const absent = [1, 2].find(
      (i) => q.code.includes('psFact' + i) && !q.code.includes('theorem psFact' + i),
    )
    const ok = q.code.includes('psConditional') || (!absent && q.code.includes('theorem psFact'))
    return {
      ok,
      worker: 'worker' + ++n,
      source: sha(q.code),
      log: ok ? 'checked' : absent ? 'Unknown identifier `psFact' + absent + '`' : 'unsolved goals',
      ...(q.kind === 'term' ? { used: true } : {}),
    }
  }
  const r = await conduct(db, plan, io)

  assert.match(prompts[5], /w1\.1/)
  assert.match(prompts[6], /w1\.2/)
  assert.doesNotMatch(prompts[6], /"status":"checked"/)
  assert.equal(r.results[0].cooperation, true)
  assert.deepEqual(r.results[0].contributors, ['w1', 'w6', 'w7'])
  assert.equal((await audit(db, plan)).ledger, r.ledger)
  db.close()
})

test('six sealed assignments keep two million tokens per method, refuse incomplete or mislabeled scores', () => {
  const plans = swarmAssignments(
    swarmNames.map(([id]) => ({ ...target, id })),
    {},
    [],
    2,
  )
  for (const strategy of ['swarm', 'independent', 'solo'] as const) {
    const group = plans.filter((p) => p.peers === strategy)
    assert.equal(
      group.reduce((n, p) => n + p.total.tokens, 0),
      2000000,
    )
    assert.equal(new Set(group.map((p) => p.cases[0].target.id)).size, 2)
    assert.equal(
      new Set(lanesFor(strategy).map((l) => peerSystem(strategy, l).baseInstructions)).size,
      strategy === 'solo' ? 1 : 4,
    )
  }
  const rows = swarmOrder.map(({ key, id }) => ({
    key,
    closed: true,
    pending: 0,
    unknown: 0,
    fault: null,
    results: [{ id, reason: 'reserve', cooperation: false }],
    tokens: 10,
    cached: 4,
    reasoning: 2,
    elapsedMs: 1000,
    verifierMs: 10,
    calls: 1,
    directors: 0,
  }))
  assert.equal(swarmComparison(rows).totals.swarm.tokens, 20)
  assert.throws(() => swarmComparison(rows.slice(0, 3)))
  assert.throws(() => swarmComparison(rows.toReversed()))
  assert.throws(() =>
    swarmComparison([{ ...rows[0], tokens: swarmLimits.tokens + 1 }, ...rows.slice(1)]),
  )
  assert.throws(() => swarmComparison([{ ...rows[0], directors: 1 }, ...rows.slice(1)]))
})
test('reserve grows with history and can narrow to a final single writer', async () => {
  assert.equal(reservation([70000, 100000], 65000), 170000)
  const { db, plan, io, lanes } = fixture('swarm', [note, note, note, note, proof, note])
  plan.total.tokens = 260000
  plan.total.calls = 5
  const r = await conduct(db, plan, io)
  assert.equal(r.calls, 5)
  assert.equal(lanes[4], lanes[0])
  assert.equal((await audit(db, plan)).ledger, r.ledger)
  db.close()
})

test('previous overrun is blocked by the growing reservation before dispatch', () => {
  const charges = [16148, 35822, 46956, 67305, 89265, 112837]
  assert(reservation(charges, 65000) > 132682)
})
test('no new calls after unmetered failure, and every concurrent request settles', async () => {
  const { db, plan, io, lanes } = fixture('swarm', [note, note, note, note, proof])
  const ask = io.ask
  io.ask = async (...args) => {
    const reply = await ask(...args)
    if (args[3] === 'alternative') throw Error('offline')
    return reply
  }
  await assert.rejects(conduct(db, plan, io))
  assert.equal(lanes.length, 4)
  const settled = db.events(plan.key).find((r) => r.kind === 'settle')!
  assert(settled.kind === 'settle')
  assert.deepEqual(
    settled.charges.map((c) => c.tokens),
    [100, 100, null, 100],
  )
  db.close()
})

test('audit locates a missing sandbox receipt without replaying a call or awarding a result', async () => {
  const { db, plan, io } = fixture('swarm', [note, search, proof, note])
  io.program = () => {
    throw Error('Sandbox cleanup failed')
  }
  await assert.rejects(conduct(db, plan, io), /Sandbox cleanup failed/)
  const before = db.events(plan.key)
  await assert.rejects(audit(db, plan), /Incomplete campaign/)
  const replay = await audit(db, plan, undefined, [], 'program-interrupted')
  assert.equal(replay.interruption, 'missing_program_receipt')
  assert.equal(replay.ledger, before.at(-1)?.digest)
  assert.deepEqual(db.events(plan.key), before)
  await assert.rejects(conduct(db, plan, io), /already opened/)
  db.close()
})

test('six fresh families run all six method orders once under the unchanged pilot limits', () => {
  const { names, order, assignments, compare, study } = replication
  assert.notEqual(study, swarmStudy)
  assert.equal(names.length, 6)
  const targets = names.map(([id]) => ({ ...target, id, family: id }))
  assert.equal(new Set(targets.map((t) => t.id)).size, 6)
  assert(targets.every((t) => !swarmNames.some(([id]) => id === t.id)))
  const plans = assignments(targets, { pin: 'fixture' }, [], 6)
  assert.equal(plans.length, 18)
  assert.equal(new Set(plans.map((p) => p.key)).size, 18)
  const permutations = new Set()
  for (const t of targets) {
    const group = plans.filter((p) => p.cases[0].target.id === t.id)
    assert.deepEqual(group.map((p) => p.peers).sort(), ['independent', 'solo', 'swarm'])
    permutations.add(group.map((p) => p.peers).join(','))
  }
  assert.equal(permutations.size, 6)
  for (const p of plans) {
    assert.deepEqual(p.limits, swarmLimits)
    assert.deepEqual(p.total, swarmLimits)
    assert.deepEqual(p.cases[0].cards, [])
    assert(p.key.startsWith(study + '-'))
  }
  assert.throws(() => assignments(targets, {}, [], 2))
  assert.throws(() => assignments(targets.toReversed(), {}, [], 6))
  const rows = order.map(({ key, id, peers }, i) => ({
    key,
    closed: true,
    pending: 0,
    unknown: 0,
    fault: null,
    results: [
      {
        id,
        reason: peers === 'swarm' && i < 3 ? 'verified' : 'reserve',
        cooperation: peers === 'swarm' && i < 3,
      },
    ],
    tokens: 100,
    cached: 30,
    reasoning: 20,
    elapsedMs: 2000,
    verifierMs: 100,
    calls: 4,
    directors: 0,
  }))
  assert.deepEqual(
    compare(rows).pairs.map((p) => p.solvedBy),
    [['swarm'], [], [], [], [], []],
  )
  assert.equal(compare(rows).totals.independent.tokens, 600)
  assert.throws(() => compare(rows.slice(0, 15)))
  assert.throws(() => compare(rows.toReversed()))
  assert.throws(() => compare([{ ...rows[0], closed: false }, ...rows.slice(1)]))
  assert.throws(() => compare([{ ...rows[0], tokens: 1000001 }, ...rows.slice(1)]))
})
