import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inferenceMetadata, usage } from '../server/adapters.ts'
import { checkReservation, checkMeter, checkAllowance } from '../server/studyAudit.ts'
import { invalidBody, studyRun } from '../server/study.ts'
import { createRun } from '../server/runner.ts'
import { inspectOfficial } from '../server/mathlib.ts'
import type { Policy } from '../shared.ts'

const settings = { model: 'test-only', effort: 'medium' } as const
const turn = JSON.stringify({
  type: 'turn.completed',
  usage: { input_tokens: 10, output_tokens: 5, cached_input_tokens: 4 },
})
test('reject missing usage, rerouting, tool use and ambiguous turns', () => {
  assert.equal(inferenceMetadata(turn, settings).tokens, 15)
  for (const extra of [
    turn,
    '{"type":"item.started","item":{"type":"command_execution"}}',
    '{"model":"other"}',
    '{"reasoning_effort":"high"}',
  ])
    assert.throws(() => inferenceMetadata(extra + '\n' + turn, settings))
  for (const data of [
    { output_tokens: 2 },
    { input_tokens: -1, output_tokens: 1 },
    { input_tokens: 1, output_tokens: 1, cached_input_tokens: 2 },
  ])
    assert.deepEqual(usage(JSON.stringify({ type: 'turn.completed', usage: data })), {})
})

async function simulate(policy: Policy, mode = 'reject', limit = 5000) {
  const r = createRun({
    problem: 'OeisA158110.a_0',
    policy,
    agents: 3,
    budget: 6,
    minutes: 60,
    engine: 'proof',
  })
  const meta = r.target.official!
  const packet = {
    lean: '4.33.1',
    theorem: 'OMA.solution : ' + meta.target,
    imports: [meta.module],
    statement: r.target.goal,
    definitions: 'reviewed',
  }
  const entries: object[] = []
  const prompts: string[] = []
  const allowance = { limit, calls: 0, maxCalls: 18, spent: 0 }
  let active = 0
  const outcome = await studyRun(r, packet, settings, allowance, {
    append: (x) => entries.push(x),
    guard: () => {},
    propose: async (prompt) => {
      assert.equal(++active, 1)
      assert.equal((entries[0] as { type: string }).type, 'reserve')
      assert.equal(prompt.includes(r.target.scope!), false)
      assert.ok(prompt.includes('reviewed'))
      prompts.push(prompt)
      await Promise.resolve()
      active--
      if (mode === 'fault' && prompts.length === 2) throw Error('Worker timed out')
      return {
        metadata: { tokens: 15, output: 5, cached: 4 },
        response: mode === 'invalid' ? 'bad' : JSON.stringify({ proof: 'skip', note: 'ignored' }),
      }
    },
    check: async (target, code) => {
      if (['solve', 'fault'].includes(mode) && prompts.length === 1)
        return inspectOfficial(target, code, 0, {
          verdict: 'accepted',
          reason: 'fixture',
          log:
            'OMA guard: ok\nOMA_AUDIT_' +
            'a'.repeat(32) +
            "\n'OMA.solution' depends on axioms: [propext]",
          problem: r.problem,
          file: 'proofs/' + r.problem + '.lean',
          ok: true,
          errors: [],
          theorem: 'OMA.solution',
          imports: meta.module,
          target: meta.target,
        })
      return { ok: false, log: 'diagnostic ' + prompts.length, receipt: undefined }
    },
  })
  return { outcome, allowance, prompts, r, entries }
}

test('serial frozen waves expose only completed peer failures in the shared arm', async () => {
  const shared = await simulate('adaptive')
  const independent = await simulate('independent')
  assert.equal(shared.allowance.spent, 90)
  assert.deepEqual(shared.prompts.slice(0, 3), independent.prompts.slice(0, 3))
  for (const [i, p] of shared.prompts.entries()) {
    for (let j = 1; j <= 6; j++) {
      assert.equal(p.includes('diagnostic ' + j), i >= 3 && j <= 3)
      assert.equal(independent.prompts[i].includes('diagnostic ' + j), i >= 3 && j === i - 2)
    }
  }
  assert.deepEqual(
    shared.r.attempts.slice(3).map((x) => x.revisionOf),
    [1, 2, 3],
  )
  const single = await simulate('single')
  assert.equal(single.prompts.length, 6)
  assert.ok(single.prompts.at(-1)?.includes('diagnostic 5'))
})

test('drain after success, preserve partial successes and never refill interrupted slots', async () => {
  const win = await simulate('adaptive', 'solve')
  assert.equal(win.outcome.accepted, true)
  assert.equal(win.prompts.length, 3)
  const broken = await simulate('independent', 'fault')
  assert.equal(broken.outcome.accepted, true)
  assert.ok(broken.outcome.fault)
  assert.equal(broken.prompts.length, 2)
  assert.equal(broken.outcome.reserved, 3)
  const capped = await simulate('adaptive', 'reject', 15)
  assert.equal(capped.prompts.length, 1)
  assert.ok(capped.outcome.fault)
  assert.equal(capped.r.attempts.length, 3)
  const malformed = await simulate('single', 'invalid')
  assert.equal(malformed.allowance.calls, 6)
  assert.ok(malformed.r.attempts.every((a) => a.state === 'pruned' && !a.code))
})

test('cross-check reservations and proposal snapshots against actual success and rejection events', async () => {
  for (const mode of ['solve', 'reject', 'invalid']) {
    const { entries, allowance } = await simulate('adaptive', mode)
    const records = JSON.parse(JSON.stringify(entries))
    const reservation = records[0].slots[0]
    const before = records.find((e: { type: string }) => e.type === 'proposal')?.slot
    const after = records.find((e: { type: string }) => e.type === 'slot').slot
    checkReservation(reservation, after, before)
    checkMeter(settings, after)
    checkAllowance(allowance, 5000, 18, allowance.spent, allowance.calls)
    assert.throws(() => checkReservation({ ...reservation, branch: 2 }, after, before))
    assert.throws(() => checkReservation(reservation, after, { ...before, tokens: 99 }))
    assert.throws(() =>
      checkAllowance({ ...allowance, limit: 10 }, 5000, 18, allowance.spent, allowance.calls),
    )
  }
})

test('allow absent model reports but reject inconsistent observed settings and malformed token counts', () => {
  const valid = { tokens: 11, cached: 6, output: 5 }
  checkMeter(settings, { ...valid, observedModel: null, observedEffort: null })
  checkMeter(settings, { ...valid, observedModel: settings.model, observedEffort: settings.effort })
  for (const wrong of [
    { observedModel: 'other' },
    { observedEffort: 'high' },
    { output: 6 },
    { cached: -1 },
    { tokens: 11.5 },
    { tokens: '11' },
  ])
    assert.throws(() => checkMeter(settings, { ...valid, ...wrong }))
})

test('diagnose malformed proof sizes without retaining contents or changing the prompt', async () => {
  assert.equal(invalidBody('unparseable'), null)
  assert.equal(invalidBody('{}'), null)
  const dimensions = (proof: string) => invalidBody(JSON.stringify({ proof, note: 'private' }))
  assert.deepEqual(dimensions('   \r\n  '), { characters: 0, lines: 0 })
  assert.deepEqual(dimensions('ab\r\ncd'), { characters: 5, lines: 2 })
  assert.deepEqual(dimensions('a'.repeat(6001)), { characters: 6001, lines: 1 })
  assert.deepEqual(dimensions(Array(101).fill('x').join('\n')), { characters: 201, lines: 101 })
  const { entries, prompts } = await simulate('single', 'invalid')
  assert.ok(JSON.stringify(entries).includes('"invalidBody":null'))
  assert.ok(!prompts.some((p) => p.includes('invalidBody')))
})
