import assert from 'node:assert/strict'
import test from 'node:test'
import { turnItems, formatSchema, model } from '../benchmarks/minif2f/threads.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { audit, conduct, type Plan, type IO } from '../server/campaign/director.ts'
import { screen } from '../server/campaign/director-verify.ts'
import { hash } from '../server/campaign/manifest.ts'
import { sha } from '../verifier/official/pins.ts'
const message = (phase: string | null, text = 'hidden', memoryCitation: object | null = null) => ({
  type: 'agentMessage',
  phase,
  text,
  memoryCitation,
})
const input = { type: 'userMessage', content: [{ text: 'prompt' }] }
const final = message('final_answer', 'exact')
function sequence(items: object[], enabled = true) {
  const state = turnItems('prompt', enabled)
  for (const item of items) state.add(item)
  return state.finish()
}
test('progress messages are never proof bytes and the legacy protocol stays frozen', () => {
  const items = [input, message('commentary'), message('partial_answer'), final]
  const output = sequence(items)
  assert.equal(output.answer, 'exact')
  assert.equal(output.issue, undefined)
  assert.deepEqual(output.progress, { commentary: 1, partial: 1 })
  assert(!JSON.stringify(output).includes('hidden'))
  assert.equal(sequence(items, false).issue, 'unexpected_phase')
})
test('no phase confusion, ambiguous answers, memory, tools or changed prompts', () => {
  for (const [items, issue] of [
    [[input, message('commentary')], 'missing_answer'],
    [[input, message('partial_answer')], 'missing_answer'],
    [[input, message(null), final], 'unexpected_phase'],
    [[input, message('unknown'), final], 'unexpected_phase'],
    [[input, final, final], 'multiple_answers'],
    [[input, final, message('commentary')], 'multiple_answers'],
    [[input, message('commentary', 'hidden', {}), final], 'memory_citation'],
    [[input, message('final_answer', 'bad', {})], 'memory_citation'],
    [[input, { type: 'commandExecution' }, final], 'unexpected_item'],
    [[input, input, final], 'user_count'],
    [[{ type: 'userMessage', content: [{ text: 'different' }] }, final], 'changed_input'],
  ] as const) {
    const result = sequence([...items])
    assert.equal(result.issue, issue)
    assert.equal(result.answer, undefined)
  }
})
const t = {
  id: 'fixture',
  decl: 'Fixture.main',
  goal: 'True',
  context: '',
  family: 'test',
  module: 'Fixture',
  difficulty: 1,
}
const job = { mode: 'repair' as const, sources: ['a1'], brief: 'repair', obligation: '' }
const raw = (proof: string, finding = '', facts: string[] = []) =>
  JSON.stringify({ proof, facts, finding })
test('correct a single outer by without weakening tactic, target and obligation checks', () => {
  const repaired = screen(t, job, raw('by\n  have h : True := by\n    trivial\n  exact h'))
  assert.equal(repaired.data?.proof, 'have h : True := by\n  trivial\nexact h')
  assert.equal(screen(t, job, raw('by_cases h : True')).data?.proof, 'by_cases h : True')
  assert.equal(screen(t, job, raw('by sorry')).issue, 'placeholder')
  assert.equal(screen(t, job, raw('set_option maxHeartbeats 100')).issue, 'command_option')
  assert.equal(screen(t, job, raw('exact Fixture.main')).issue, 'target_reference')
  assert.equal(screen(t, job, raw('exact psFact1')).issue, 'unbound_fact')
  assert.equal(screen(t, job, raw('exact True.intro', '', ['True'])).issue, 'unexpected_facts')
  assert.equal(screen(t, job, raw('skip')).issue, 'no_op')
  assert.equal(
    screen(t, job, raw('exact True.intro', 'x'.repeat(1201))).data?.proof,
    'exact True.intro',
  )
  assert.equal(screen(t, job, raw('exact True.intro', 'x'.repeat(1201))).data?.finding, '')
  assert.equal(screen(t, job, 'bad').issue, 'json')
  assert.equal(screen(t, job, '{}').issue, 'schema')
})
test('only bounded rejection labels survive into subsequent director prompts and journal replay', async () => {
  const db = new BudgetLedger(':memory:', () => 10000)
  const limits = { calls: 5, tokens: 325000, seconds: 7200 }
  const plan: Plan = {
    key: 'test',
    protocol: 'phase-aware-v1',
    cases: [
      {
        target: t,
        cards: [
          { id: 'a1', mode: 'repair', sources: [], status: 'rejected', proof: 'exact broken' },
        ],
      },
    ],
    limits,
    total: limits,
    pins: {},
  }
  const decide = (jobs: object[]) =>
    JSON.stringify({ jobs, lastCall: 'none', reason: 'Choose a branch' })
  const answers = [decide([job]), raw('set_option hiddenMarker 55'), decide([])]
  const prompts: string[] = []
  const io: IO = {
    async ask(format, prompt) {
      const n = prompts.push(prompt)
      const usage = {
        inputTokens: 10,
        cachedInputTokens: 2,
        outputTokens: 10,
        reasoningOutputTokens: 5,
        totalTokens: 20,
      }
      return {
        response: answers.shift()!,
        model,
        effort: 'xhigh',
        usage,
        cumulative: usage,
        thread: sha('thread' + n),
        turn: sha('turn' + n),
        schema: hash(formatSchema(format)),
      }
    },
    async check() {
      throw Error('must not dispatch invalid output')
    },
  }
  const result = await conduct(db, plan, io)
  assert.deepEqual(result.rejections, ['command_option'])
  assert.match(prompts[2], /command_option/)
  assert.doesNotMatch(JSON.stringify(db.events(plan.key)), /hiddenMarker/)
  await audit(db, plan)
  db.close()
})

import { continuation } from '../server/campaign/director-continuation.ts'
test('one continuation ledger preserves per-case ceilings and forbids rolling over earlier balances', () => {
  const cases = ['a', 'b', 'c', 'd'].map((id) => ({ target: { ...t, id }, cards: [] }))
  const p = continuation(cases, 'both')
  assert.deepEqual(
    p.cases.map((c) => c.target.id),
    ['c', 'd'],
  )
  assert.deepEqual(p.limits, { calls: 5, tokens: 325000, seconds: 7200 })
  assert.deepEqual(p.total, { calls: 10, tokens: 650000, seconds: 14400 })
  const one = continuation(cases, 'untouched')
  assert.deepEqual(
    one.cases.map((c) => c.target.id),
    ['d'],
  )
  assert.deepEqual(one.total, one.limits)
  assert.equal(one.key, p.key)
  assert.throws(() => continuation(cases.slice(1), 'both'))
  assert.throws(() => continuation(cases, 'different'))
})
