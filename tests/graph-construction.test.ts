import assert from 'node:assert/strict'
import { test } from 'node:test'
import { model, formatSchema } from '../benchmarks/minif2f/threads.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { ladder, replayLedger, type IO, type Plan } from '../server/campaign/ladder.ts'
import { hash } from '../server/campaign/manifest.ts'
import { splitPlan, type Target } from '../server/campaign/assembly.ts'
import { sha } from '../verifier/official/pins.ts'

const key = 'graph-construction-01'
const t: Target = {
  id: 'Demo.target',
  decl: 'Demo.target',
  family: 'demo',
  difficulty: 32,
  module: 'FormalConjectures.Demo',
  goal: 'theOriginal',
  context:
    'namespace Demo\ndef HasFarEdges := edgeCondition\nnoncomputable def h := privateDefinition',
}
const split = splitPlan(t, 'exact combine psFact1 psFact2', ['theUpperBound', 'theConstruction'])!
const plan: Plan = {
  study: key,
  feedback: 'construction-v1',
  targets: [t],
  handoff: { parent: sha('parent'), source: sha('opening'), split, threads: ['parent'] },
  excludedThreads: [sha('prior'), sha('parent')],
  controls: 'tested',
  policy: 'frozen',
  environment: { model, image: 'fixture', revision: 'test', cli: 'cli' },
}
async function run(mode: string) {
  let now = 0
  const db = new BudgetLedger(':memory:', () => now)
  const prompts: string[] = [],
    checks: string[] = []
  const io: IO = {
    async write(role, prompt, reset) {
      assert(role.endsWith('/specialist'))
      assert.equal(reset, !prompts.length)
      prompts.push(prompt)
      const n = prompts.length
      if (mode === 'time') now += 3100000
      const tokens = mode === 'over' ? 195001 : mode === 'reserve' ? 131000 : 30000
      return {
        model,
        effort: 'xhigh',
        schema: hash(formatSchema('tactics')),
        thread: mode === 'reuse' ? 'prior' : 'new',
        turn: String(n),
        usage:
          mode === 'unknown'
            ? undefined
            : {
                inputTokens: tokens - 1000,
                outputTokens: 1000,
                totalTokens: tokens,
                cachedInputTokens: 1000,
                reasoningOutputTokens: 400,
              },
        proof:
          mode === 'invalid'
            ? 'classical'
            : mode === 'repeat'
              ? 'exact wrong'
              : n < 3 || mode === 'stale'
                ? 'exact wrong' + n
                : 'exact finished',
      }
    },
    async check(q, fresh) {
      assert.notEqual(q.kind, 'full')
      const code = q.code
      checks.push(code)
      const respond = (ok: boolean, log: string, extra = {}) => ({
        source: sha(code),
        worker: String(checks.length),
        ok,
        log,
        ...extra,
      })
      if (code.includes('  skip\n')) return respond(false, 'unsolved goals')
      for (const name of ['psFact1', 'psFact2']) {
        if (
          code.includes(name) &&
          !code.includes('(' + name + ' :') &&
          !code.includes('theorem ' + name + ' :')
        )
          return respond(
            false,
            mode === 'bad-cut' && checks.length > 6
              ? 'wrong failure'
              : 'Unknown identifier `' + name + '`',
          )
      }
      if (q.kind === 'term') {
        if (checks.length > 6) {
          assert(
            code.includes('theorem psFact2 : theConstruction') &&
              code.includes('psConditional (psFact1 : theUpperBound)'),
          )
          assert(code.includes('getUsedConstants.contains `psFact2'))
        }
        return respond(true, 'ok', {
          used: mode !== 'gate' && (mode !== 'unused' || checks.length <= 6),
        })
      }
      if (code.includes('exact wrong')) {
        assert(q.countErrors)
        return respond(false, 'rejection', {
          errors: mode === 'stale' ? 3 : 4 - prompts.length,
          feedback: 'own error ' + prompts.length,
        })
      }
      if (code.includes('exact finished') && fresh && mode === 'drift')
        return respond(false, 'lost')
      return respond(true, 'ok')
    },
  }
  try {
    const r = await ladder(db, plan, io)
    assert.deepEqual(r, await replayLedger(db, key))
    await assert.rejects(ladder(db, plan, io), /already bound/)
    for (const e of db.events(key))
      if (e.kind === 'reserve') {
        assert.equal(e.request.width, 1)
        assert.equal(e.request.perCallTokens, 65000)
        assert.deepEqual(e.request.caps, { calls: 3, tokens: 195000, seconds: 7200 })
        assert.deepEqual(e.request.runCaps, e.request.caps)
        assert(e.request.minSeconds >= 1800 + 6 * 380)
      }
    return { r, prompts, checks }
  } finally {
    db.close()
  }
}

test('only the graph specialist sees its fact, required definition and own feedback, with no original credit', async () => {
  const { r, prompts, checks } = await run('success')
  assert.equal(prompts.length, 3)
  for (const [i, p] of prompts.entries()) {
    assert(p.includes('theConstruction') && p.includes('edgeCondition'))
    assert(!/theUpperBound|theOriginal|privateDefinition|psFact|combine|Demo.target/.test(p))
    if (i) assert(p.includes('own error ' + i))
  }
  assert.equal(r.status, 'complete')
  assert.equal(r.reason, 'verified_helper')
  const [out] = r.runs
  assert.equal(out.solved, false)
  assert.equal(out.winner, null)
  assert.equal(out.assembly, false)
  assert.equal(out.helpers, 1)
  const exact = checks.filter((c) => c.includes('exact finished') && !c.includes('psConditional'))
  assert.equal(exact.length, 3)
  assert(exact.every((c) => sha(c) === out.verifiedHelper))
  assert.equal(r.tokens, 90000)
})
test('a failed pair, reused thread, missing usage or overrun stops dispatch', async () => {
  for (const mode of ['gate', 'reuse', 'unknown', 'over']) {
    const { r } = await run(mode)
    assert.equal(r.status, 'halted', mode)
    assert.equal(r.calls, mode === 'gate' ? 0 : 1)
    if (mode === 'unknown') assert.equal(r.tokens, null)
  }
})
test('the specialist stops on repetition, no progress or inadequate time or token reserve', async () => {
  for (const [mode, n, why] of [
    ['invalid', 2, 'repeated'],
    ['repeat', 2, 'repeated'],
    ['stale', 3, 'stalled'],
    ['time', 1, 'reserve'],
    ['reserve', 1, 'reserve'],
  ] as const) {
    const { r } = await run(mode)
    assert.equal(r.status, 'futility')
    assert.equal(r.calls, n, mode)
    assert.equal(r.runs[0].reason, why)
    assert.equal(r.runs[0].helpers, 0)
  }
})
test('failed confirmation, missing compiled use or unrelated deletion failure cannot earn a helper', async () => {
  for (const mode of ['drift', 'unused', 'bad-cut']) {
    const { r } = await run(mode)
    assert.equal(r.status, 'halted', mode)
    assert.equal(r.runs.length, 0)
  }
})

test('reject a changed split, missing thread exclusion, or substitute study before a ticket', async () => {
  const db = new BudgetLedger(':memory:')
  const never = async (): Promise<never> => assert.fail('No IO before scope validation')
  try {
    const h = plan.handoff!
    for (const invalid of [
      { ...plan, excludedThreads: [sha('unrelated')] },
      { ...plan, handoff: { ...h, split: { ...split, target: sha('other') } } },
      { ...plan, handoff: { ...h, split: { ...split, facts: split.facts.slice(0, 1) } } },
      { ...plan, feedback: 'selection-v1' as const },
    ]) {
      await assert.rejects(ladder(db, invalid, { write: never, check: never }))
      assert.equal(db.events(key).length, 0)
    }
  } finally {
    db.close()
  }
})
