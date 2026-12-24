import test from 'node:test'
import assert from 'node:assert/strict'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { conduct, audit, report, type Plan, type IO } from '../server/campaign/director.ts'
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
  jobs: [],
  obligation: '',
  ...fields,
})
const search = action('program', { program: 'print([7])' })
const proof = action('proof', { proof: 'trivial' })
const stop = action('stop')
const delegate = action('delegate', {
  jobs: [{ mode: 'repair', sources: ['w1'], brief: 'Use the evidence', obligation: '' }],
})
function fixture(strategy: 'director' | 'solo' | 'parallel' | 'selective', replies: unknown[]) {
  const db = new BudgetLedger(':memory:', () => 1000)
  const limits = { calls: replies.length, tokens: 65000 * replies.length, seconds: 7200 }
  const plan: Plan = {
    protocol: 'phase-aware-v1',
    tools: strategy,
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
test('director sees the result before spending on a specialist, and the ledger reconstructs it', async () => {
  const { db, plan, io, prompts, events } = fixture('director', [search, delegate, proof])
  const r = await conduct(db, plan, io)
  assert.deepEqual(events.slice(0, 4), ['director', 'run', 'director', 'specialist-3'])
  assert.match(prompts[1], /71492/)
  assert.match(prompts[2], /71492/)
  assert.equal(r.results[0].reason, 'verified')
  assert.equal(r.results[0].cooperation, false)
  assert.equal(r.calls, 3)
  assert.equal(r.tokens, 300)
  assert.equal(r.tools?.executed, 1)
  assert.equal((await audit(db, plan)).ledger, r.ledger)
  await assert.rejects(conduct(db, plan, io), /already opened/)
  db.close()
})
test('solo has the same sandbox, verifier and feedback, and can revise before a proof', async () => {
  const { db, plan, io, prompts, lanes } = fixture('solo', [
    search,
    search,
    action('proof', { proof: 'exact bad' }),
    proof,
  ])
  const r = await conduct(db, plan, io)
  assert.deepEqual(lanes, Array(4).fill('solo'))
  assert.match(prompts[1], /71492/)
  assert.match(prompts[3], /unsolved goals/)
  assert.equal(r.results[0].reason, 'verified')
  assert.equal(r.tools?.executed, 2)
  assert.equal(r.calls, 4)
  assert.equal((await audit(db, plan)).ledger, r.ledger)
  db.close()
})
test('parallel sessions see only their own evidence and both simultaneous turns are billed', async () => {
  const { db, plan, io, prompts, lanes } = fixture('parallel', [
    search,
    action('proof', { proof: 'exact bad' }),
    proof,
    stop,
  ])
  const r = await conduct(db, plan, io)
  assert.notEqual(lanes[0], lanes[1])
  assert.deepEqual(lanes.slice(0, 2), lanes.slice(2))
  assert.match(prompts[2], /71492/)
  assert.doesNotMatch(prompts[3], /71492/)
  assert.doesNotMatch(prompts[2], /exact bad/)
  assert.match(prompts[3], /exact bad/)
  assert.equal(r.calls, 4)
  assert.equal(r.tokens, 400)
  assert.equal((await audit(db, plan)).ledger, r.ledger)
  db.close()
})
test('mixed instructions and unauthorized dispatch are charged but never executed', async () => {
  const { db, plan, io, events } = fixture('solo', [
    delegate,
    { ...search, proof: 'trivial' },
    stop,
  ])
  const r = await conduct(db, plan, io)
  assert.deepEqual(events, ['solo', 'solo', 'solo'])
  assert.equal(r.calls, 3)
  assert.equal((await audit(db, plan)).ledger, r.ledger)
  db.close()
})
test('a forged execution receipt stops before the next request', async () => {
  const { db, plan, io } = fixture('solo', [search, proof])
  io.program = () => ({ worker: 'new', source: sha('different'), status: 'data', data: [1], ms: 1 })
  await assert.rejects(conduct(db, plan, io))
  assert.equal(report(db, plan.key).calls, 1)
  db.close()
})
test('only another session supplying a necessary checked fact earns cooperation credit', async () => {
  const split = action('decompose', { proof: 'exact psFact1 rfl', facts: ['1 = (1 : Nat) → True'] })
  const request = action('delegate', {
    jobs: [{ mode: 'lemma', brief: 'Close this fact', sources: ['w1'], obligation: 'w1.1' }],
  })
  const lemma = action('lemma', { proof: 'intro; trivial', obligation: 'w1.1' })
  for (const strategy of ['solo', 'director'] as const) {
    const { db, plan, io } = fixture(
      strategy,
      strategy === 'solo' ? [split, lemma] : [split, request, lemma],
    )
    let workers = 0
    io.check = async (q) => {
      const ok = q.code.includes('psConditional') || q.code.includes('theorem psFact1')
      return {
        ok,
        worker: 'worker' + ++workers,
        source: sha(q.code),
        log: ok
          ? 'checked'
          : q.code.includes('psFact1')
            ? 'Unknown identifier `psFact1`'
            : 'unsolved goals',
        ...(q.kind === 'term' ? { used: true } : {}),
      }
    }
    const r = await conduct(db, plan, io)
    assert.equal(r.results[0].reason, 'verified')
    assert.equal(r.results[0].cooperation, strategy === 'director')
    assert.equal((await audit(db, plan, io.check)).ledger, r.ledger)
    db.close()
  }
})
test('a lane cannot change session mid-search or reuse another lane’s session', async () => {
  for (const strategy of ['solo', 'parallel'] as const) {
    const { db, plan, io } = fixture(strategy, [search, proof])
    const ask = io.ask
    io.ask = async (...args) => {
      const turn = await ask(...args)
      return { ...turn, thread: strategy === 'solo' ? sha(turn.turn) : sha('reused') }
    }
    await assert.rejects(conduct(db, plan, io), /Session integrity/)
    const r = report(db, plan.key)
    assert.equal(r.tokens, 200)
    assert(!r.closed)
    db.close()
  }
})
test('a bad cumulative token meter blocks another turn and never counts as zero', async () => {
  const { db, plan, io } = fixture('solo', [search, search, proof])
  const ask = io.ask
  io.ask = async (...args) => {
    const turn = await ask(...args)
    return { ...turn, cumulative: turn.usage }
  }
  await assert.rejects(conduct(db, plan, io), /unknown_usage/)
  const r = report(db, plan.key)
  assert.equal(r.tokens, null)
  assert.equal(r.calls, 2)
  assert.equal(r.tools?.executed, 1)
  db.close()
})
test('a miss reaches the next decision and costs no proof attempt', async () => {
  const { db, plan, io, events, prompts } = fixture('director', [search, stop])
  io.program = (code) => ({ worker: 'box', source: sha(code), status: 'empty', ms: 7 })
  const r = await conduct(db, plan, io)
  assert.deepEqual(events, ['director', 'director'])
  assert.match(prompts[1], /empty/)
  assert.equal(r.tools?.empty, 1)
  assert.equal(r.verifierMs, 0)
  assert.equal(r.results[0].reason, 'director_stop')
  assert.equal((await audit(db, plan)).ledger, r.ledger)
  db.close()
})
test('reject unsafe proof bytes before storage but keep the actionable reason', async () => {
  const { db, plan, io, prompts } = fixture('solo', [
    action('proof', { proof: 'native_decide' }),
    stop,
  ])
  const r = await conduct(db, plan, io)
  assert.deepEqual(r.rejections, ['command_native'])
  assert.match(prompts[1], /command_native/)
  assert.equal((await audit(db, plan)).ledger, r.ledger)
  db.close()
})

const name = 'proofswarm-' + 'a'.repeat(36)
const event = '1000000000000000000 ' + 'b'.repeat(64) + ' ' + name + ' proofswarm-mathlib:4.33.1 '
const killed = {
  name,
  events: event + 'oom <no value>\n' + event + 'die 137',
  start: 1000000000000,
  end: 1000000000000,
  status: 137,
  verdict: null,
}
test('only a confirmed bounded helper kill is recoverable, even on replay', async () => {
  const split = action('decompose', { proof: 'exact psFact1 rfl', facts: ['1 = (1 : Nat) → True'] })
  for (const memory of [
    killed,
    { ...killed, events: '' },
    { ...killed, events: killed.events.replace(name, 'wrong') },
    { ...killed, events: killed.events.replace('oom', 'kill') },
    { ...killed, start: killed.end - 1 },
    { ...killed, status: 1 },
    { ...killed, events: killed.events.replace('4.33', '4.32') },
  ]) {
    const { db, plan, io, prompts } = fixture('solo', [split, proof])
    db.now = () => killed.end
    const check = io.check
    io.check = async (q, fresh) =>
      q.kind === 'helper'
        ? { ok: false, log: 'Memory limit', source: sha(q.code), worker: name, memory }
        : check(q, fresh)
    if (memory === killed) {
      const r = await conduct(db, plan, io)
      assert.match(prompts[1], /Memory limit/)
      assert.equal(r.results[0].reason, 'verified')
      assert.equal((await audit(db, plan)).ledger, r.ledger)
    } else {
      await assert.rejects(conduct(db, plan, io))
      assert.equal(prompts.length, 1)
    }
    db.close()
  }
})
test('solo continuation keeps previous evidence, card numbers and one logical owner', async () => {
  const { db, plan, io, prompts } = fixture('solo', [
    action('lemma', { proof: 'intro; trivial', obligation: 'w3.1' }),
    stop,
  ])
  plan.cases[0].cards = [
    { id: 'w1', mode: 'challenge', status: 'experiment', feedback: 'empty', sources: [] },
    { id: 'w2', mode: 'challenge', status: 'experiment', feedback: 'witness', sources: ['w1'] },
    {
      id: 'w3',
      mode: 'decompose',
      status: 'conditional',
      proof: 'exact psFact1 rfl',
      facts: ['1 = (1 : Nat) → True'],
      sources: ['w1', 'w2'],
    },
    {
      id: 'w4',
      mode: 'lemma',
      status: 'memory',
      feedback: 'Memory limit',
      obligation: 'w3.1',
      sources: ['w3'],
    },
  ]
  let workers = 0
  io.check = async (q) => {
    const ok = q.code.includes('theorem psFact1')
    return {
      ok,
      worker: 'worker' + ++workers,
      source: sha(q.code),
      log: ok
        ? 'checked'
        : q.code.includes('psFact1')
          ? 'Unknown identifier `psFact1`'
          : 'unsolved goals',
      ...(q.kind === 'term' ? { used: true } : {}),
    }
  }
  const r = await conduct(db, plan, io)
  assert.match(prompts[0], /Memory limit/)
  assert.equal(r.calls, 1)
  assert.deepEqual(r.results[0].contributors, ['w3', 'w5'])
  assert.equal(r.results[0].cooperation, false)
  assert.equal((await audit(db, plan)).ledger, r.ledger)
  db.close()
})
test('a helper memory failure during confirmation still blocks the study', async () => {
  const split = action('decompose', { proof: 'exact psFact1 rfl', facts: ['1 = (1 : Nat) → True'] })
  const { db, plan, io, prompts } = fixture('solo', [
    split,
    action('lemma', { obligation: 'w1.1', proof: 'intro; trivial' }),
    proof,
  ])
  db.now = () => killed.end
  let counter = 0
  io.check = async (q, fresh) =>
    fresh
      ? { ok: false, log: 'Memory limit', source: sha(q.code), worker: name, memory: killed }
      : { ok: true, log: 'checked', source: sha(q.code), worker: 'lean' + ++counter }
  await assert.rejects(conduct(db, plan, io))
  assert.equal(prompts.length, 2)
  assert.equal(report(db, plan.key).closed, false)
  db.close()
})

test('a confirmed deadline allows a different attempt, never proof credit or a successful confirmation', async () => {
  const start = killed.start,
    end = start + 360500
  const eventAt = (ms: number, action: string) =>
    String(start + ms) +
    '000000 ' +
    'b'.repeat(64) +
    ' ' +
    name +
    ' proofswarm-mathlib:4.33.1 ' +
    action
  const evidence = {
    name,
    start,
    end,
    timeout: 360000,
    events: [
      eventAt(10, 'start <no value>'),
      eventAt(360020, 'kill <no value>'),
      eventAt(360450, 'die 137'),
    ].join('\n'),
  }
  for (const kind of ['helper', 'direct', 'invalid', 'confirmation']) {
    const split = action('decompose', {
      proof: 'exact psFact1 rfl',
      facts: ['1 = (1 : Nat) → True'],
    })
    const { db, plan, io, prompts } = fixture('solo', [
      kind === 'helper' ? split : action('proof', { proof: 'exact True.intro' }),
      proof,
    ])
    const check = io.check
    let now = start,
      n = 0
    db.now = () => now
    io.check = async (q, fresh) => {
      n++
      if (n === 1 && kind === 'confirmation')
        return { ok: true, worker: 'confirmed-first', source: sha(q.code), log: 'ok' }
      if (n === (kind === 'confirmation' ? 2 : 1)) {
        now = end
        return {
          ok: false,
          log: 'Lean reached the deadline',
          source: sha(q.code),
          worker: name,
          deadline: kind === 'invalid' ? { ...evidence, events: '' } : evidence,
        }
      }
      return check(q, fresh)
    }
    if (kind === 'invalid' || kind === 'confirmation') {
      await assert.rejects(conduct(db, plan, io))
      assert.equal(prompts.length, 1)
    } else {
      const r = await conduct(db, plan, io)
      assert.match(prompts[1], /"status":"timeout"/)
      assert.equal(r.results[0].reason, 'verified')
      assert.equal(r.verifierMs, 360500)
      assert.equal((await audit(db, plan)).ledger, r.ledger)
    }
    db.close()
  }
})

const paired = action('decompose', {
  facts: ['1 = (1 : Nat)', '2 = (2 : Nat)'],
  proof: 'have := psFact1; have := psFact2; trivial',
  obligation: '2',
  finding: 'These two independent branches can be worked simultaneously.',
})
const branch = (i: number) => action('lemma', { obligation: 'w1.' + i, proof: 'rfl' })
test('selective solver keeps the lead, shares a checked split, and bills two branches without a planning call', async () => {
  const { db, plan, io, lanes, prompts } = fixture('selective', [
    paired,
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
  assert.deepEqual(lanes, ['selective', 'selective', 'specialist-3'])
  assert.match(prompts[1], /w1\.1/)
  assert.match(prompts[2], /w1\.2/)
  assert.doesNotMatch(prompts[2], /"status":"checked"/)
  assert.equal(r.calls, 3)
  assert.equal(r.tokens, 300)
  assert.equal(r.results[0].cooperation, true)
  assert.equal((await audit(db, plan, io.check)).ledger, r.ledger)
  db.close()
})
test('no specialist on declined, rejected, one-fact or underfunded splits', async () => {
  for (const reason of ['declined', 'rejected', 'one', 'time', 'calls', 'tokens']) {
    const { db, plan, io, lanes } = fixture('selective', [
      reason === 'declined'
        ? { ...paired, obligation: '' }
        : reason === 'one'
          ? { ...paired, facts: ['1 = (1 : Nat)'] }
          : paired,
      stop,
      stop,
      stop,
    ])
    if (reason === 'time') plan.limits.seconds = 4800
    if (reason === 'calls') plan.limits.calls = 3
    if (reason === 'tokens') plan.limits.tokens = 190000
    if (reason === 'rejected')
      io.check = async (q) => ({
        ok: false,
        source: sha(q.code),
        worker: 'test',
        log: 'unsolved goals',
      })
    const r = await conduct(db, plan, io)
    assert.deepEqual(lanes, ['selective', 'selective'], reason)
    assert.equal(r.results[0].cooperation, false)
    assert.equal((await audit(db, plan)).ledger, r.ledger)
    db.close()
  }
})
test('a specialist cannot switch branches or spend another call and the lead can repair', async () => {
  const { db, plan, io, lanes, prompts } = fixture('selective', [
    paired,
    branch(1),
    branch(1),
    proof,
  ])
  const r = await conduct(db, plan, io)
  assert.deepEqual(lanes, ['selective', 'selective', 'specialist-3', 'selective'])
  assert.match(prompts[3], /"status":"invalid"/)
  assert.equal(r.calls, 4)
  assert.equal(r.results[0].cooperation, false)
  assert.equal((await audit(db, plan)).ledger, r.ledger)
  db.close()
})
test('a long split check withdraws the offer without losing the checked split or lead', async () => {
  const { db, plan, io, lanes, prompts } = fixture('selective', [paired, stop, stop, stop])
  let now = 1000
  db.now = () => now
  plan.total.seconds = 5500
  const check = io.check
  io.check = async (...args) => {
    now += 210000
    return check(...args)
  }
  const r = await conduct(db, plan, io)
  assert.deepEqual(lanes, ['selective', 'selective'])
  assert.match(prompts[1], /"status":"conditional"/)
  assert(
    db
      .events(plan.key)
      .some(
        (e) => e.kind === 'decision' && (e.detail.pair as { launch?: boolean })?.launch === false,
      ),
  )
  assert.equal((await audit(db, plan)).ledger, r.ledger)
  db.close()
})
