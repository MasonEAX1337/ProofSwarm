import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { hash } from '../benchmarks/minif2f/panel.ts'
import { formatSchema, model } from '../benchmarks/minif2f/threads.ts'
import { sha } from '../verifier/official/pins.ts'
import { type IO } from '../server/campaign/capability.ts'
import {
  adaptiveKey,
  adaptiveBudget,
  budget,
  handoffKey,
  type Assignment,
  conduct,
  inspectHandoff,
  dependency,
  pairSource,
} from '../server/campaign/handoff.ts'

const plan: Assignment = {
  target: {
    id: 'putnam_1900_a5',
    tier: 'advanced',
    stratum: 'putnam',
    family: 'fixture',
    split: 'Valid',
    opens: [],
    statement: '(secret : True) : True',
    proposition: '∀ (secret : True), True',
    statementHash: sha('∀ (secret : True), True'),
    sourceHash: 's',
    shape: 'shape',
    line: 1,
    induction: null,
  },
  fact: 'True',
  caps: budget,
  history: 'h',
  controls: 'c',
  policy: 'p',
  environment: { revision: 'git', image: 'image', cli: 'cli', model },
}
function fixture(scripts: string[], adaptive = false) {
  const key = adaptive ? adaptiveKey : handoffKey
  const assignment = adaptive ? { ...plan, adaptive: true as const, caps: adaptiveBudget } : plan
  let time = 0
  const db = new BudgetLedger(':memory:', () => time)
  const prompts: string[] = [],
    resets: boolean[] = [],
    sources: string[] = []
  const io: IO = {
    async write(prompt, reset) {
      assert.equal(db.events(key).at(-1)?.kind, 'reserve')
      const i = prompts.length
      prompts.push(prompt)
      resets.push(reset)
      assert(i < scripts.length)
      return {
        thread: 'thread-' + resets.filter(Boolean).length,
        turn: 'turn-' + i,
        model,
        effort: 'xhigh',
        schema: hash(formatSchema('tactics')),
        proof: scripts[i],
        queries: [],
        usage: {
          inputTokens: 15000,
          cachedInputTokens: 3000,
          outputTokens: 5000,
          reasoningOutputTokens: 4000,
          totalTokens: 20000,
        },
      }
    },
    async check(code) {
      sources.push(code)
      const ok = !code.includes('bad')
      return {
        ok,
        log: ok ? 'clean' : 'failed',
        diagnostic: ok ? '' : 'fix me',
        source: sha(code),
        errors: ok ? 0 : 1,
        worker: 'w' + sources.length,
      }
    },
    async diagnose() {
      return { progress: null, signatures: ['signature'] }
    },
  }
  return {
    db,
    io,
    prompts,
    resets,
    sources,
    run: () => conduct(db, assignment, io),
    advance: (ms: number) => (time += ms),
  }
}
test('One joint allowance, two private threads, each with one revision and a signed-off dependency', async () => {
  const f = fixture(['exact bad1', 'exact True.intro', 'exact bad2', 'exact psCheckedFact'])
  const r = await f.run()
  assert.equal(r.status, 'verified')
  assert.equal(r.tokens, 80000)
  assert.equal(r.calls, 4)
  assert.deepEqual(f.resets, [true, false, true, false])
  assert(f.prompts.slice(0, 2).every((p) => !p.includes('secret')))
  assert.match(f.prompts[1], /fix me/)
  assert.match(f.prompts[2], /secret/)
  assert.match(f.prompts[2], /psCheckedFact/)
  assert(f.prompts[2].includes(r.steps[1].check!.source))
  assert.doesNotMatch(f.prompts[2], /bad1|fix me|True.intro/)
  assert.match(f.prompts[3], /bad2/)
  assert.equal(f.sources.length, 6)
  assert.equal(f.sources[1], f.sources[2])
  assert.equal(f.sources[4], f.sources[5])
  assert(f.sources[4].includes('theorem psCheckedFact : True := by\n  exact True.intro'))
  assert.deepEqual(r, inspectHandoff(f.db))
  await assert.rejects(f.run())
  assert.equal(f.prompts.length, 4)
  const requests = f.db.events(handoffKey).filter((e) => e.kind === 'reserve')
  assert(
    requests.every(
      (e) =>
        e.request.perCallTokens === 65000 &&
        e.request.caps.tokens === 260000 &&
        e.request.caps.calls === 4 &&
        e.request.caps.seconds === 7200,
    ),
  )
  assert.equal(requests[2].request.context.parent, r.steps[1].check!.source)
  f.db.close()
})
test('Failed prerequisite blocks transfer, individual caps cannot be moved between roles', async () => {
  for (const [proofs, stop] of [
    [['exact bad', 'exact bad2'], 'helper_rejected'],
    [['trivial', 'exact bad', 'exact bad2'], 'original_rejected'],
  ] as const) {
    const f = fixture([...proofs]),
      r = await f.run()
    assert.equal(r.status, stop)
    assert.equal(r.calls, proofs.length)
    assert.deepEqual(inspectHandoff(f.db), r)
    f.db.close()
  }
})
test('No further calls after invalid output, replay faults, usage faults, drift or lost reserve', async () => {
  for (const [mode, status] of Object.entries({
    invalid: 'invalid_run',
    meter: 'usage_unknown',
    overrun: 'overrun',
    lost: 'insufficient_reserve',
    drift: 'invalid_run',
    thread: 'invalid_run',
    replay: 'replay_failed',
    duplicate: 'invalid_run',
  })) {
    const f = fixture(['trivial', 'exact psCheckedFact'])
    const { write, check } = f.io
    f.io.write = async (...args) => {
      const a = await write(...args)
      if (mode === 'meter') delete a.usage
      if (mode === 'invalid') {
        delete a.proof
        a.issue = 'leading_by'
      }
      if (mode === 'overrun') Object.assign(a.usage!, { inputTokens: 256000, totalTokens: 261000 })
      if (mode === 'lost') f.advance(6000000)
      if (mode === 'drift') a.effort = 'medium'
      if (mode === 'thread') a.thread = 'same'
      if (mode === 'duplicate') a.turn = 'same'
      return a
    }
    f.io.check = async (code) => {
      const c = await check(code)
      if (mode === 'replay' && f.sources.length === 2) c.ok = false
      return c
    }
    const r = await f.run()
    assert.equal(r.status, status, mode)
    assert.equal(r.calls, ['thread', 'duplicate'].includes(mode) ? 2 : 1, mode)
    if (mode === 'meter') assert.equal(r.tokens, null)
    f.db.close()
  }
})
test('Only proof-term use with a matching deletion failure can earn cooperation credit', () => {
  const missing = {
    ok: false,
    diagnostic: 'Line 1, column 6: Unknown identifier `psCheckedFact.le_map_sum`',
  }
  assert(dependency('exact psCheckedFact.le_map_sum', missing, true))
  assert(!dependency('exact psCheckedFact', missing, false))
  assert(!dependency('exact psCheckedFact', { ...missing, ok: true }, true))
  assert(
    !dependency(
      'exact psCheckedFact',
      { ok: false, diagnostic: 'Unknown identifier `other`' },
      true,
    ),
  )
  assert(!dependency('exact psCheckedFact2', missing, true))
  const normal = pairSource(plan, 'trivial', 'exact psCheckedFact')
  const removed = pairSource(plan, undefined, 'exact psCheckedFact')
  assert.equal(normal.replace('theorem psCheckedFact : True := by\n  trivial\n', ''), removed)
  assert(!removed.includes('theorem psCheckedFact'))
})

function improving() {
  const f = fixture(
    ['skip1\nexact bad1', 'skip1\nexact bad2', 'trivial', 'exact bad3', 'exact psCheckedFact'],
    true,
  )
  const check = f.io.check
  f.io.check = async (code) => ({
    ...(await check(code)),
    ...(code.includes('bad1') ? { errors: 3 } : {}),
  })
  f.io.diagnose = async () => ({
    progress: { steps: 1, total: 2, facts: 0, reduced: 0, goals: 1, gap: null },
    prefix: [sha('skip1')],
    signatures: [],
  })
  return f
}
test('Adaptive allowance earns a third helper turn only after measured progress, then protects two consumer turns', async () => {
  const f = improving()
  const r = await f.run()
  assert.equal(r.status, 'verified')
  assert.equal(r.calls, 5)
  assert.equal(r.tokens, 100000)
  assert.deepEqual(f.resets, [true, false, false, true, false])
  assert(f.prompts.slice(0, 3).every((x) => !x.includes('secret')))
  assert.match(f.prompts[2], /bad2/)
  assert.match(f.prompts[3], /psCheckedFact/)
  assert.doesNotMatch(f.prompts[3], /bad1|bad2|trivial/)
  const tickets = f.db
    .events(adaptiveKey)
    .filter((e) => e.kind === 'reserve')
    .map((e) => e.request)
  assert.deepEqual(
    tickets.map((x) => x.context.lastTry),
    [false, false, true, false, true],
  )
  assert.deepEqual(
    tickets.map((x) => x.minSeconds),
    [6100, 6100, 6100, 4700, 3050],
  )
  assert(
    tickets.every((x) => x.caps.tokens === 325000 && x.caps.calls === 5 && x.caps.seconds === 7200),
  )
  assert.equal(f.db.events(handoffKey).length, 0)
  assert.deepEqual(inspectHandoff(f.db, adaptiveKey), r)
  await assert.rejects(f.run())
  f.db.close()
})
test('Stale errors, missing evidence or replacing a checked prefix preclude extra helper work', async () => {
  for (const reason of ['equal', 'missing', 'changed', 'shorter', 'no-prefix']) {
    const f = improving(),
      { diagnose, check } = f.io
    f.io.check = async (code) => ({
      ...(await check(code)),
      ...(reason === 'equal' ? { errors: 2 } : {}),
    })
    f.io.diagnose = async (...args) => {
      const result = await diagnose(...args)
      if (f.prompts.length === 2) {
        if (reason === 'missing') result.progress = null
        if (reason === 'changed') result.prefix = [sha('other')]
        if (reason === 'shorter') {
          result.progress!.steps = 0
          result.prefix = []
        }
        if (reason === 'no-prefix') delete result.prefix
      }
      return result
    }
    const r = await f.run()
    assert.equal(r.status, 'helper_rejected', reason)
    assert.equal(r.calls, 2)
    assert.deepEqual(inspectHandoff(f.db, adaptiveKey), r)
    f.db.close()
  }
})
test('Adaptive turns cannot migrate or consume the consumer reserve', async () => {
  const a = fixture(['trivial', 'exact bad1', 'exact bad2'], true)
  const r = await a.run()
  assert.equal(r.status, 'original_rejected')
  assert.equal(r.calls, 3)
  a.db.close()
  for (const reason of ['time', 'tokens']) {
    const f = improving(),
      { write } = f.io
    f.io.write = async (...args) => {
      const a = await write(...args)
      if (reason === 'time') f.advance(551000)
      else Object.assign(a.usage!, { inputTokens: 60001, totalTokens: 65001 })
      return a
    }
    const r = await f.run()
    assert.equal(r.status, 'insufficient_reserve', reason)
    assert.equal(r.calls, 2)
    f.db.close()
  }
})
