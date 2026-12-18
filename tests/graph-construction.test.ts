import assert from 'node:assert/strict'
import { test } from 'node:test'
import { model, formatSchema } from '../benchmarks/minif2f/threads.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { ladder, replayLedger, type IO, type Plan } from '../server/campaign/ladder.ts'
import { hash } from '../server/campaign/manifest.ts'
import { assemble, helper, splitPlan, type Target } from '../server/campaign/assembly.ts'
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
const bound: Plan = {
  ...plan,
  study: 'upper-bound-01',
  feedback: 'upper-bound-v1',
  savedConstruction: {
    ledger: sha('graph-study'),
    replay: sha('replay'),
    source: sha(helper(t, split, 1, 'exact archived')),
    proof: 'exact archived',
  },
}
async function run(mode: string, assignment = plan) {
  const partial = assignment.study === 'partial-upper-01'
  const upper = partial || assignment.study === bound.study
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
        ...(mode === 'restricted'
          ? {
              issue: 'command',
              restriction: 'restricted' as const,
              trigger: 'lean' as const,
              line: 1,
            }
          : {}),
        model,
        effort: 'xhigh',
        schema: hash(formatSchema(partial && mode !== 'old-schema' ? 'partial' : 'tactics')),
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
        ...(partial && mode === 'abstain' ? { abstained: true } : {}),
        proof:
          partial && mode === 'abstain'
            ? undefined
            : partial && mode === 'full'
              ? 'exact finished'
              : partial && ['one', 'two', 'unused', 'bad-cut', 'both-ok'].includes(mode)
                ? fragment(mode)
                : mode === 'invalid'
                  ? 'classical'
                  : mode === 'repeat'
                    ? 'exact wrong'
                    : n < 3 || mode === 'stale'
                      ? 'exact wrong' + n
                      : 'exact finished',
      }
    },
    async check(q, fresh) {
      if (!upper) assert.notEqual(q.kind, 'full')
      if (upper && q.kind === 'full' && mode === 'reject-original')
        return { source: sha(q.code), worker: 'reject', ok: false, log: 'unsolved goals' }
      const code = q.code
      checks.push(code)
      const respond = (ok: boolean, log: string, extra = {}) => ({
        source: sha(code),
        worker: String(checks.length),
        ok,
        log,
        ...extra,
      })
      if (upper && code.includes('exact archived') && mode === 'missing')
        return respond(false, 'drift')
      if (code.includes('  skip\n'))
        return respond(false, 'unsolved goals', q.countErrors ? { errors: 1 } : {})
      for (const name of ['psFact1', 'psFact2']) {
        if (
          code.includes(name) &&
          !code.includes('(' + name + ' :') &&
          !code.includes('theorem ' + name + ' :')
        )
          return respond(
            false,
            (mode === 'bad-cut' && checks.length > 6) || (q.kind === 'full' && mode === name)
              ? 'wrong failure'
              : 'Unknown identifier `' + name + '`',
          )
      }
      if (q.kind === 'term') {
        if (!upper && checks.length > 6) {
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
      if (mode === 'both-ok' && code.includes('theorem psFact1 : theUpperBound'))
        return respond(false, 'failed', { errors: 1 })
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
    const r = await ladder(db, assignment, io)
    assert.deepEqual(r, await replayLedger(db, assignment.study))
    await assert.rejects(ladder(db, assignment, io), /already bound/)
    for (const e of db.events(assignment.study!))
      if (e.kind === 'reserve') {
        assert.equal(e.request.width, 1)
        assert.equal(e.request.perCallTokens, 65000)
        assert.deepEqual(
          e.request.caps,
          partial
            ? { calls: 1, tokens: 65000, seconds: 7200 }
            : { calls: 3, tokens: 195000, seconds: 7200 },
        )
        assert.deepEqual(e.request.runCaps, e.request.caps)
        assert.equal(e.request.minSeconds, upper ? 5340 : 4200)
      }
    return { r, prompts, checks, events: db.events(assignment.study!) }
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

test('upper bound alone goes to a fresh session and both exact proofs are required in the original', async () => {
  const { r, prompts, checks, events } = await run('success', bound)
  assert.equal(prompts.length, 3)
  for (const [i, p] of prompts.entries()) {
    assert(p.includes('theUpperBound') && p.includes('edgeCondition'))
    assert(
      !/theConstruction|theOriginal|privateDefinition|psFact|combine|archived|Demo.target/.test(p),
    )
    if (i) assert(p.includes('own error ' + i))
  }
  assert.equal(r.reason, 'verified_assembly')
  const [out] = r.runs
  assert(out.solved && out.assembly)
  const built = assemble(t, split, ['exact finished', 'exact archived'])
  assert.equal(out.winner, sha(built.code))
  assert.equal(checks.filter((c) => c === built.code).length, 3)
  assert.equal(checks.filter((c) => c === helper(t, split, 0, 'exact finished')).length, 2)

  const before = events.slice(
    0,
    events.findIndex((e) => e.kind === 'reserve'),
  )
  const saved = before.some(
    (e) =>
      e.kind === 'decision' &&
      (e.detail.check as { code?: string })?.code === helper(t, split, 1, 'exact archived'),
  )
  const dep = checks.some(
    (s) =>
      s.includes('OMA.solution') &&
      ['psFact1', 'psFact2'].every((n) => s.includes('getUsedConstants.contains `' + n)),
  )
  assert(saved)
  assert(dep)
  assert(built.without.every((c) => checks.includes(c)))
  const event = events.find((e) => e.kind === 'decision' && e.detail.composition)
  assert(event?.kind === 'decision')
  assert.deepEqual(event.detail.composition, {
    parent: plan.handoff!.source,
    helper: sha(helper(t, split, 0, 'exact finished')),
    construction: bound.savedConstruction!.source,
    original: sha(built.code),
  })
})
test('upper bound dispatch fails closed on a changed archive, gate, or thread', async () => {
  await assert.rejects(run('success', { ...bound, savedConstruction: undefined }))
  await assert.rejects(
    run('success', {
      ...bound,
      savedConstruction: { ...bound.savedConstruction!, proof: 'exact changed' },
    }),
  )
  for (const mode of ['missing', 'gate', 'reuse', 'unknown', 'over']) {
    const { r } = await run(mode, bound)
    assert.equal(r.status, 'halted', mode)
    assert.equal(r.calls, ['missing', 'gate'].includes(mode) ? 0 : 1)
    if (mode === 'unknown') assert.equal(r.tokens, null)
  }
})
test('no credit for a broken dependency, failed confirmation, failed assembly or wrong deletion cause', async () => {
  for (const mode of ['drift', 'unused', 'psFact1', 'psFact2']) {
    const { r } = await run(mode, bound)
    assert.equal(r.status, 'halted', mode)
    assert.equal(r.calls, 3)
    assert(!r.runs.some((x) => x.solved))
  }
  const { r } = await run('reject-original', bound)
  assert(!r.runs[0].solved)
  assert.equal(r.runs[0].reason, 'assembly_rejected')
})
test('upper bound repairs honor the stop rules and cannot spend a fourth call', async () => {
  for (const [mode, n, why] of [
    ['stale', 3, 'stalled'],
    ['invalid', 2, 'repeated'],
    ['time', 1, 'reserve'],
    ['reserve', 1, 'reserve'],
    ['repeat', 2, 'repeated'],
  ] as const) {
    const { r, checks } = await run(mode, bound)
    assert.equal(r.status, 'futility')
    assert.equal(r.calls, n)
    assert.equal(r.runs[0].reason, why)
    assert(!checks.some((s) => s.includes('OMA.solution')))
  }
})

test('fixed trigger feedback preserves the two-strike stop and works in ledger replay', async () => {
  const { r, prompts } = await run('restricted', bound)
  assert.equal(r.calls, 2)
  assert.equal(r.runs[0].reason, 'repeated')
  assert(prompts[1].includes('standalone word Lean'))
  assert(!prompts[1].includes('theConstruction'))
})

const partialPlan: Plan = { ...bound, study: 'partial-upper-01', feedback: 'partial-upper-v1' }
function fragment(mode: string) {
  return [
    'classical',
    'have leftStep : ∀ k : ℕ, k ≤ k + 1 := by',
    mode === 'one' || mode === 'both-ok' ? '  exact doneA' : '  exact wrongA',
    'have rightStep : ∀ k : ℕ, k ≤ k + 2 := by',
    mode === 'both-ok' ? '  exact doneB' : '  exact wrongB',
    'apply combine',
    'exact leftStep',
    'exact rightStep',
  ].join('\n')
}
test('one partial writer, then isolate each proposed fact and qualify only the gaps', async () => {
  for (const mode of ['one', 'two']) {
    const { r, prompts, checks, events } = await run(mode, partialPlan)
    assert.equal(prompts.length, 1)
    assert(
      prompts[0].includes('theUpperBound') &&
        prompts[0].includes('partial proof') &&
        prompts[0].includes('null'),
    )
    assert(!/theConstruction|theOriginal|privateDefinition|archived|Demo.target/.test(prompts[0]))
    assert.equal(r.runs[0].reason, 'decomposed')
    assert(!r.runs[0].solved && !r.runs[0].assembly)
    const entry = events.find((e) => e.kind === 'decision' && e.detail.decomposition)
    assert(entry?.kind === 'decision')
    const d = entry.detail.decomposition as {
      split: { facts: string[]; proof: string }
      blocks: { ok: boolean }[]
      qualified: boolean
    }
    assert(d.qualified)
    assert.deepEqual(
      d.blocks.map((b) => b.ok),
      [mode === 'one', false],
    )
    assert.equal(d.split.facts.length, mode === 'one' ? 1 : 2)
    assert.deepEqual(r.runs[0].obligations, d.split.facts)
    assert.equal(d.split.proof.includes('exact doneA'), mode === 'one')
    assert(
      checks.some(
        (c) =>
          c.includes('psConditional') &&
          c.includes(' : (theUpperBound)') &&
          c.includes('hasLooseBVar 0'),
      ),
    )
    assert(!checks.some((c) => c.includes('OMA.solution')))
    assert(checks.length <= 14)
  }
})
test('abstentions, invalid output, unlocated rejections and failed controls remain separate', async () => {
  for (const [mode, reason] of [
    ['abstain', 'abstained'],
    ['invalid', 'invalid_submission'],
    ['fail', 'no_blocks'],
    ['unused', 'unqualified'],
    ['bad-cut', 'unqualified'],
    ['both-ok', 'continuation_failed'],
  ]) {
    const { r, checks } = await run(mode, partialPlan)
    assert.equal(r.runs[0].reason, reason, mode)
    assert(!r.runs[0].solved)
    if (['abstain', 'invalid'].includes(mode)) assert.equal(checks.length, 5)
  }
  for (const mode of ['old-schema', 'reuse', 'unknown', 'over'])
    assert.equal((await run(mode, partialPlan)).r.status, 'halted')
  const { r } = await run('full', partialPlan)
  assert.equal(r.reason, 'verified_assembly')
  assert.equal(r.calls, 1)
})
