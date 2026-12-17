import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sha } from '../verifier/official/pins.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { hash } from '../server/campaign/manifest.ts'
import { direct, helper, splitPlan, type Target } from '../server/campaign/assembly.ts'
import { ladder, replayLedger, type IO, type Plan } from '../server/campaign/ladder.ts'
import { formatSchema, model } from '../benchmarks/minif2f/threads.ts'
import { soloFirst } from '../server/campaign/solo-first.ts'
import { rejectionFeedback } from '../server/campaign/ladder-recovery.ts'
import { certificate, type Branch } from '../server/campaign/counterexamples.ts'
import { gap, specialist, canDelegate, redirected } from '../server/campaign/late-handoff.ts'

const t: Target = { ...soloFirst.target, family: 'fixture' }
const fact = '2 + 2 = 4'
const proof = 'classical\nhave missing : ' + fact + ' := by\n  exact broken\nexact missing'
const src = direct(t, proof)
const log = (line: number) =>
  'does not compile\nOMASubmission_3.lean:' + line + ':4: error: unknown tactic'
const rejection = { source: sha(src), log: log(7), worker: 'w', ok: false }
const split = splitPlan(t, 'classical\nexact psFact1', [fact])!
const clipped = 'does not compile\n' + ('\n' + log(7).split('\n')[1]).padStart(6000, 'x')
const probe = async () => ({
  code: 1,
  worker: 'other',
  out: [5, 6, 7]
    .map((line) =>
      JSON.stringify({
        fileName: 'Helper.lean',
        severity: 'error',
        data: 'unknown tactic',
        pos: { line, column: 4 },
      }),
    )
    .join('\n'),
})

test('an official rejection with a partly visible suffix recovers all locations, never acceptance', async () => {
  const r = await rejectionFeedback(clipped, probe, true)
  assert.deepEqual(r.probe?.sites, [
    [5, 4],
    [6, 4],
    [7, 4],
  ])
  assert.equal(r.log, clipped)
  assert.match(r.probe!.feedback!, /Line 5/)
  assert.equal((await rejectionFeedback(clipped, probe)).probe, undefined)
  assert.equal((await rejectionFeedback(log(7), async () => assert.fail(), true)).probe, undefined)
  await assert.rejects(rejectionFeedback(clipped.replace(':7:', ':9:'), probe, true))
  await assert.rejects(
    rejectionFeedback(clipped, async () => ({ ...(await probe()), code: 0 }), true),
  )
})
test('only a single located local proof can be promoted from an unchanged direct submission', () => {
  assert.deepEqual(gap(t, src, rejection), split)
  for (const v of [
    { ok: true },
    { source: 'bad' },
    { log: clipped },
    { log: log(5) },
    { log: log(7) + '\n' + log(8).split('\n')[1] },
    { log: log(7) + ' maximum number of heartbeats' },
  ])
    assert.equal(gap(t, src, { ...rejection, ...v }), null)
  for (const code of [
    src.replace('OMA.solution', 'other'),
    src.replace('exact missing', 'exact missing2'),
    src.replace('  classical', '  have missing := x'),
    src.replace('exact missing', 'exact psFact1'),
  ])
    assert.equal(gap(t, code, { ...rejection, source: sha(code) }), null)
  const left = { calls: 1, seconds: 6114, tokens: 167496 }
  assert(canDelegate(left))
  for (const low of [{ calls: 0 }, { seconds: 4400 }, { tokens: 64999 }])
    assert(!canDelegate({ ...left, ...low }))
})
const names = ['Nat.mul_comm']
const failedBody = 'intro x\n  omega\n  omega'
const branches: Branch[] = [6, 7].map((line) => ({
  line,
  vars: ['x'],
  premises: [['prime', 'x']],
  goal: ['lt', 'x', 2],
}))
const digest = sha(
  certificate(
    t,
    branches.map((branch) => ({ branch, values: [2] })),
  ),
)
async function exercise(mode: string, carried = false) {
  const guided = mode.startsWith('guided')
  const exploring = mode.startsWith('arithmetic-v2')
  const task = exploring
    ? splitPlan(t, 'exact psFact1', [
        '∀ u : ℕ, ∃ v w : ℕ, Nat.Prime v ∧ Nat.Prime w ∧ u < v ∧ 5 * v < 3 * w ∧ w < 2 * v',
      ])!
    : split
  const arithmetic = guided || mode.startsWith('arithmetic')
  let now = 1000
  const db = new BudgetLedger(':memory:', arithmetic ? () => now : undefined)
  const plan: Plan = {
    study: guided ? redirected.key : carried ? specialist.key : soloFirst.key,
    ...(guided
      ? {
          opening: {
            ledger: 'b'.repeat(64),
            proof: failedBody,
            certificate: mode === 'guided-drift' ? '0'.repeat(64) : digest,
            rejection: {
              worker: 'prior',
              ok: false,
              log: 'failed',
              source: sha(helper(t, split, 0, failedBody)),
              feedback:
                'Line 6, column 4: omega could not prove the goal:\nLine 7, column 4: omega could not prove the goal:',
            },
          },
        }
      : {}),
    feedback: exploring ? 'counterexamples-v2' : arithmetic ? 'counterexamples-v1' : 'adaptive-v2',
    targets: [t],
    ...(carried
      ? { handoff: { parent: 'a'.repeat(64), source: sha(src), split: task, threads: ['old'] } }
      : { index: hash(names) }),
    policy: 'fixture',
    controls: 'test',
    environment: { model, revision: 'test', image: 'test', cli: 'test' },
  }
  const key = plan.study!
  let n = 0
  const inputs = new Map<string, string[]>()
  const io: IO = {
    async write(session, prompt, reset) {
      const role = session.split('/').at(-1)!
      const calls = inputs.get(role) ?? []
      assert.equal(reset, calls.length === 0)
      calls.push(prompt)
      inputs.set(role, calls)
      const specialist = role === 'specialist'
      const turn = calls.length
      if (mode === 'arithmetic-low') now += 800000
      if (mode === 'arithmetic-v2-reserve' && turn === 1) now += 500000
      const body = specialist
        ? mode === 'repeat'
          ? 'classical'
          : mode === 'reject' || (mode === 'repair' && turn === 1)
            ? 'exact nope' + turn
            : mode === 'identical'
              ? 'exact nope'
              : 'rfl'
        : role === 'solo' || role === 'left'
          ? 'classical'
          : role === 'right'
            ? turn === 3
              ? 'rfl'
              : 'exact bad' + turn
            : turn < 5
              ? 'exact bad' + turn
              : proof
      const total = mode === 'overrun' ? 130001 : mode === 'reserve' ? 65001 : 2200
      return {
        proof:
          mode === 'guided-win'
            ? 'rfl'
            : arithmetic
              ? 'intro ' + (turn === 1 ? 'x' : 'y') + '\n  omega'
              : body,
        model,
        effort: 'xhigh',
        turn: String(++n),
        thread: mode === 'reuse' || mode === 'guided-reuse' ? 'old' : session,
        schema: hash(formatSchema('tactics')),
        usage:
          mode === 'unknown'
            ? undefined
            : {
                inputTokens: total - 100,
                cachedInputTokens: 5,
                outputTokens: 100,
                reasoningOutputTokens: 20,
                totalTokens: total,
              },
      }
    },
    async check(q, fresh) {
      const code = q.code,
        bad = code.match(/exact bad(\d)/)
      const blank = code.includes('  skip\n')
      if (mode === 'guided-low' && q.kind === 'term') now += 800000
      if (exploring && q.kind === 'snapshot') {
        assert(code.includes('ps_slice; omega'))
        return {
          ok: false,
          worker: String(++n),
          source: sha(code),
          log: 'snapshot',
          branches: [
            {
              line: 6,
              omitted: 1,
              vars: ['a', 'b', 'c'],
              premises: [
                ['prime', 'a'],
                ['prime', 'b'],
                ['prime', 'c'],
                ['lt', 700, 'a'],
                ['lt', 'a', 'b'],
                ['lt', 'b', 'c'],
                ['le', 'b', ['mul', 2, 'a']],
                ['le', 'c', ['mul', 2, 'b']],
              ],
              goal: 'False',
            },
          ],
        }
      }
      if (exploring && code.includes('Nat.primeCounting')) {
        if (mode === 'arithmetic-v2-reserve') now += 380000
        if (
          mode === 'arithmetic-v2-fallback' ||
          (fresh && q.kind === 'helper' && mode === 'arithmetic-v2-drift')
        )
          return { ok: false, worker: String(++n), source: sha(code), log: 'invalid' }
      }
      if (arithmetic && q.kind === 'snapshot')
        return {
          ok: false,
          log: 'snapshot',
          worker: String(++n),
          source: sha(code),
          branches: guided
            ? mode === 'guided-missing'
              ? branches.slice(0, 1)
              : branches
            : [{ line: 6, vars: ['x'], premises: [['prime', 'x']], goal: ['lt', 'x', 2] }],
        }
      if (arithmetic && /intro [xy]/.test(code))
        return {
          ok: false,
          log: 'omega',
          worker: String(++n),
          source: sha(code),
          feedback: 'Line 6, column 4: omega could not prove the goal:',
        }
      if (
        (mode === 'arithmetic-fail' || (mode === 'arithmetic-drift' && fresh)) &&
        code.includes('psCounterexamples')
      )
        return {
          ok: false,
          log: 'failed',
          worker: String(++n),
          source: sha(code),
        }
      const cut =
        code.includes('psFact1') &&
        !code.includes('theorem psFact1 ') &&
        !code.includes('(psFact1 :')
      const ok = !(
        bad ||
        blank ||
        cut ||
        code === src ||
        code.includes('exact nope') ||
        (mode === 'gate' && code.includes('theorem psConditional'))
      )
      const message = ok
        ? 'passed'
        : cut
          ? 'Unknown identifier `psFact1`'
          : blank
            ? 'unsolved goals'
            : bad
              ? 'does not compile' +
                '\nOMASubmission_8.lean:5:2: error: invalid'.repeat(6 - Number(bad[1]))
              : code === src
                ? log(7)
                : 'bad step'
      return {
        ok,
        source: sha(code),
        worker: String(++n),
        log: message,
        ...(q.kind === 'term'
          ? {
              used:
                mode !== 'unused' && !(mode === 'ignore' && code.includes('theorem OMA.solution')),
            }
          : {}),
      }
    },
  }
  try {
    const result = await ladder(db, plan, io, names)
    assert.deepEqual(await replayLedger(db, key, names), result)
    await assert.rejects(ladder(db, plan, io, names))
    return { result, inputs, rows: db.events(key) }
  } finally {
    db.close()
  }
}
test('stop setup-only loops per session, keep productive peers and delegate after turn five', async () => {
  const { result, inputs, rows } = await exercise('ok')
  assert.equal(inputs.get('solo')?.length, 2)
  assert.equal(inputs.get('left')?.length, 2)
  assert.equal(inputs.get('right')?.length, 3)
  assert.equal(inputs.get('planner')?.length, 5)
  assert.equal(inputs.get('specialist')?.length, 1)
  assert(rows.some((e) => e.kind === 'decision' && e.detail.retired === 'solo'))
  assert(result.runs.find((r) => r.arm === 'cooperative')?.assembly)
})
test('carry only a verified reduction to a fresh specialist, repair once and replay the assembly', async () => {
  const { result, inputs, rows } = await exercise('repair', true)
  assert.equal(result.calls, 2)
  assert.equal(result.runs.length, 1)
  assert(result.runs[0].assembly && result.runs[0].solved && result.runs[0].helpers === 1)
  assert.deepEqual([...inputs.keys()], ['specialist'])
  const prompts = inputs.get('specialist')!
  assert(
    prompts[0].includes(fact) && !prompts[0].includes(t.goal) && !prompts[0].includes('broken'),
  )
  assert(prompts[1].includes('bad step'))
  const tickets = rows.filter((e) => e.kind === 'reserve')
  assert(
    tickets.every(
      (e) =>
        e.request.width === 1 && e.request.minSeconds === 5340 && e.request.perCallTokens === 65000,
    ),
  )
  assert.deepEqual(tickets[0].request.caps, { calls: 2, tokens: 130000, seconds: 7200 })
  assert.equal((await exercise('ok', true)).result.calls, 1)
})
test('fail closed on an unverified gap, missing dependency, repeated answers, session reuse and bad metering', async () => {
  for (const m of ['gate', 'unused']) assert.equal((await exercise(m, true)).result.calls, 0)
  for (const m of ['unknown', 'overrun', 'reuse']) {
    const { result } = await exercise(m, true)
    assert.equal(result.calls, 1)
    assert.equal(result.status, 'halted')
  }
  assert.equal((await exercise('repeat', true)).result.runs[0].reason, 'repeated')
  const { result } = await exercise('reject', true)
  assert(!result.runs[0].solved && result.calls === 2)
  assert.equal((await exercise('reserve', true)).result.calls, 1)
})

test('a repeated rejection retires the specialist and an accepted but unused fact gives no win', async () => {
  const { rows, result } = await exercise('identical', true)
  assert.equal(result.runs[0].reason, 'repeated')
  assert.equal(rows.filter((e) => e.kind === 'decision' && e.detail.duplicate).length, 1)
  const ignored = await exercise('ignore', true)
  assert.equal(ignored.result.reason, 'unused_dependency')
  assert.equal(ignored.result.calls, 1)
  assert.equal(ignored.result.runs.length, 0)
})

test('recover a multiline statement or an inline proof only when the error is in the proof', () => {
  const multiline = direct(t, proof.replace(' : 2 + 2 = 4 := by', ' :\n    2 + 2 = 4 := by'))
  const inline = direct(t, proof.replace('by\n  exact', 'by exact'))
  assert.deepEqual(gap(t, multiline, { ...rejection, source: sha(multiline), log: log(8) }), split)
  assert.deepEqual(
    gap(t, inline, { ...rejection, source: sha(inline), log: log(6).replace(':4:', ':34:') }),
    split,
  )
  assert.equal(gap(t, inline, { ...rejection, source: sha(inline), log: log(6) }), null)
})

test('steer only a funded second specialist turn and replay the same decision without model IO', async () => {
  const { inputs, rows, result } = await exercise('arithmetic', true)
  const [first, second] = inputs.get('specialist')!
  assert.doesNotMatch(first, /Change strategy/)
  assert.match(second, /Change strategy/)
  assert.match(second, /x=2/)
  assert.equal(result.calls, 2)
  assert.equal(result.runs[0].helpers, 0)
  assert.equal(result.runs[0].solved, false)
  assert.equal(rows.filter((e) => e.kind === 'decision' && e.detail.counterexample).length, 1)
  const drift = await exercise('arithmetic-drift', true)
  assert.equal(drift.result.calls, 1)
  assert.equal(drift.result.reason, 'counterexample_integrity')
  for (const mode of ['arithmetic-low', 'arithmetic-fail']) {
    const alt = await exercise(mode, true)
    assert.equal(alt.result.calls, 2)
    assert.doesNotMatch(alt.inputs.get('specialist')![1], /Change strategy/)
    if (mode === 'arithmetic-low') assert(!JSON.stringify(alt.rows).includes('ps_snapshot'))
  }
})

test('a fresh specialist sees the first rejection and both confirmed examples before its only call', async () => {
  const { inputs, rows, result } = await exercise('guided', true)
  const prompts = inputs.get('specialist')!
  assert.equal(prompts.length, 1)
  assert(prompts[0].includes(failedBody) && prompts[0].includes(fact))
  assert(!prompts[0].includes('broken') && !prompts[0].includes(t.goal))
  assert.match(prompts[0], /Change strategy/)
  assert.match(prompts[0], /Line 6 .*x=2/)
  assert.match(prompts[0], /Line 7 .*x=2/)
  assert.equal(result.calls, 1)
  assert.equal(result.runs[0].helpers, 0)
  assert(!result.runs[0].solved)
  const ticket = rows.find((e) => e.kind === 'reserve')!
  assert.deepEqual(ticket.request.caps, { calls: 1, tokens: 65000, seconds: 7200 })
  assert.equal(ticket.request.minSeconds, 5340)
  assert.equal(ticket.request.perCallTokens, 65000)
  const win = await exercise('guided-win', true)
  assert(win.result.runs[0].solved && win.result.runs[0].assembly)
  assert.equal(win.result.calls, 1)
})
test('insufficient reserve, stale or incomplete evidence cannot unlock a guided call', async () => {
  for (const mode of ['guided-drift', 'guided-missing', 'guided-low']) {
    const { inputs, result } = await exercise(mode, true)
    assert.equal(inputs.size, 0)
    assert.equal(result.calls, 0)
    assert.equal(result.status, 'halted')
  }
  const prior = await exercise('guided-reuse', true)
  assert.equal(prior.result.reason, 'session_integrity')
  assert.equal(prior.result.calls, 1)
})

test('a projected witness can steer a funded repair to a checked conditional, without awarding credit', async () => {
  for (const mode of ['arithmetic-v2', 'arithmetic-v2-fallback']) {
    const { inputs, rows, result } = await exercise(mode, true)
    assert.equal(result.calls, 2)
    assert(!result.runs[0].solved && result.runs[0].helpers === 0)
    const [first, second] = inputs.get('specialist')!
    assert.doesNotMatch(first, /hPrerequisite/)
    assert.match(second, /Omitted hypotheses/)
    assert.match(second, /missing premise is unproved/)
    assert.match(second, mode.endsWith('fallback') ? /Nat.choose/ : /Nat.primeCounting/)
    assert.match(second, /hPrerequisite/)
    assert.doesNotMatch(second, /psFact1/)
    assert(rows.some((e) => e.kind === 'decision' && e.detail.construction))
  }
})
test('stop an optional construction to save the full reserve and halt on replay mismatch', async () => {
  const { inputs, result } = await exercise('arithmetic-v2-reserve', true)
  assert.equal(result.calls, 2)
  assert.match(inputs.get('specialist')![1], /Omitted hypotheses/)
  assert.doesNotMatch(inputs.get('specialist')![1], /hPrerequisite/)
  const bad = await exercise('arithmetic-v2-drift', true)
  assert.equal(bad.result.calls, 1)
  assert.equal(bad.result.reason, 'counterexample_integrity')
})

test('the same witness pattern warns only the originating writer and never rejects a new source by shape', async () => {
  const { inputs, rows } = await exercise('arithmetic-v2-repeat')
  for (const role of ['left', 'right', 'solo']) {
    const prompts = inputs.get(role)!
    assert.equal(prompts.length, 3)
    assert.doesNotMatch(prompts[1], /same prime ratio pattern/)
    assert.match(prompts[2], /same prime ratio pattern/)
    assert.doesNotMatch(prompts[2], /hPrerequisite/)
    assert(rows.some((e) => e.kind === 'decision' && e.detail.role === role && e.detail.repeats))
  }
})
