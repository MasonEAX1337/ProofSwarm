import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatSchema, model } from '../benchmarks/minif2f/threads.ts'
import { sha } from '../verifier/official/pins.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { hash } from '../server/campaign/manifest.ts'
import { splitPlan, type Target } from '../server/campaign/assembly.ts'
import { ladder, replayLedger, type Plan, type IO } from '../server/campaign/ladder.ts'
import { hindman, signatureNames, signatureText, packet } from '../server/campaign/hindman.ts'

const t: Target = {
  id: 'Mock.original',
  decl: 'Mock.original',
  family: 'mock',
  module: 'FormalConjectures.Mock',
  goal: 'privateOriginal',
  context: 'parent secret',
  difficulty: 32,
}
const split = splitPlan(t, 'exact privateAssembly psFact1', ['closedRequirement'])!
const lines = signatureNames.map((n, i) =>
  JSON.stringify({
    fileName: 'Helper.lean',
    severity: 'information',
    pos: { line: i + 3, column: 0 },
    data: n + ' : checkedType',
  }),
)
const log = lines.map((l) => JSON.parse(l).data).join('\n')
const p: Plan = {
  study: 'hindman-01',
  feedback: 'hindman-v1',
  targets: [t],
  handoff: { parent: sha('pilot'), source: sha('source'), threads: ['parent'], split },
  excludedThreads: [sha('parent'), sha('earlier')],
  policy: 'fixed',
  controls: 'fixed',
  supportDigest: sha(packet(log)),
  environment: { model, image: 'test', revision: 'test', cli: 'test' },
}
test('bind signature lookup to exact declarations and ordered Lean diagnostics', () => {
  assert.equal(signatureText(0, lines.join('\n')), log)
  for (const bad of [
    lines.slice(1),
    [...lines, lines[0]],
    lines.map((x) => x.replace('Helper.lean', 'Other.lean')),
    lines.map((x) => x.replace('Hindman.', 'Wrong.')),
  ])
    assert.throws(() => signatureText(0, bad.join('\n')))
  assert.throws(() => signatureText(1, lines.join('\n')))
})
async function exercise(mode: string) {
  let now = 0
  const db = new BudgetLedger(':memory:', () => now)
  const prompts: string[] = []
  let n = 0
  const io: IO = {
    async write(session, prompt, reset) {
      assert(session.endsWith('/specialist'))
      assert.equal(reset, prompts.length === 0)
      prompts.push(prompt)
      const turn = prompts.length
      if (mode === 'time') now += 1870000
      const tokens = mode === 'over' ? 195001 : mode === 'reserve' ? 130001 : 21000
      return {
        model,
        effort: 'xhigh',
        schema: hash(formatSchema('tactics')),
        thread: mode === 'reuse' ? 'earlier' : 'specialist',
        turn: String(turn),
        proof: mode === 'invalid' ? 'classical' : turn < 3 ? 'exact wrong' + turn : 'exact solved',
        usage:
          mode === 'unknown'
            ? undefined
            : {
                inputTokens: tokens - 1500,
                outputTokens: 1500,
                cachedInputTokens: 5000,
                reasoningOutputTokens: 400,
                totalTokens: tokens,
              },
      }
    },
    async check(q, fresh) {
      const code = q.code
      const response = (ok: boolean, log: string, extra = {}) => ({
        source: sha(code),
        worker: String(++n),
        ok,
        log,
        ...extra,
      })
      if (mode === 'gate' && code.includes('theorem psConditional'))
        return response(false, 'gate failed')
      if (q.kind === 'signatures') {
        assert(fresh)
        return response(true, mode === 'drift' ? log + ' changed' : log)
      }
      if (code.includes('  skip\n')) return response(false, 'unsolved goals')
      if (
        code.includes('psFact1') &&
        !code.includes('(psFact1 :') &&
        !code.includes('theorem psFact1 :')
      )
        return response(false, 'Unknown identifier `psFact1`')
      if (q.kind === 'term')
        return response(true, 'ok', { used: mode !== 'unused' || !code.includes('OMA.solution') })
      if (code.includes('exact wrong')) {
        assert(q.countErrors)
        return response(false, 'failure', {
          errors: mode === 'stale' ? 2 : 3 - prompts.length,
          feedback: 'own diagnostic ' + prompts.length,
        })
      }
      return response(true, 'ok')
    },
  }
  try {
    const result = await ladder(db, p, io)
    assert.deepEqual(await replayLedger(db, hindman.key), result)
    await assert.rejects(ladder(db, p, io), /already bound/)
    for (const e of db.events(hindman.key))
      if (e.kind === 'reserve') {
        assert.equal(e.request.width, 1)
        assert.equal(e.request.perCallTokens, 65000)
        assert.deepEqual(e.request.caps, { calls: 3, tokens: 195000, seconds: 7200 })
        assert.equal(e.request.minSeconds, 5340)
      }
    return { result, prompts }
  } finally {
    db.close()
  }
}
test('fresh specialist sees only the closed premise, checked library names and own feedback, then assembles', async () => {
  const { prompts, result } = await exercise('success')
  assert.equal(result.reason, 'verified_assembly')
  assert.equal(result.tokens, 63000)
  assert.equal(prompts.length, 3)
  assert.match(prompts[0], /Hindman\.FS_partition_regular/)
  assert.match(prompts[0], /closedRequirement/)
  assert.match(prompts[2], /own diagnostic 2/)
  assert.doesNotMatch(prompts.join(' '), /privateAssembly|privateOriginal|parent secret/)
})
test('signature drift, repeated ineffective work, usage failure and reuse fail closed', async () => {
  for (const [mode, calls] of [
    ['drift', 0],
    ['gate', 0],
    ['invalid', 2],
    ['stale', 2],
    ['unknown', 1],
    ['over', 1],
    ['reuse', 1],
    ['unused', 3],
  ] as const) {
    const { result } = await exercise(mode)
    assert.equal(result.calls, calls, mode)
    assert.equal(result.status, ['invalid', 'stale'].includes(mode) ? 'futility' : 'halted', mode)
    if (mode === 'unknown') assert.equal(result.tokens, null)
  }
})

test('leave the full verification reserve intact after settlement and refuse altered bindings', async () => {
  for (const mode of ['time', 'reserve']) {
    const { result } = await exercise(mode)
    assert.equal(result.calls, 1)
    assert.equal(result.runs[0].reason, 'reserve')
  }
  const db = new BudgetLedger(':memory:')
  try {
    for (const tamper of [
      { excludedThreads: [sha('other')] },
      { supportDigest: undefined },
      { targets: [t, t] },
      { feedback: 'pivot-v1' as const },
    ]) {
      const unused = async (): Promise<never> => {
        throw Error('unexpected IO')
      }
      await assert.rejects(ladder(db, { ...p, ...tamper }, { check: unused, write: unused }))
      assert.equal(db.events(hindman.key).length, 0)
    }
  } finally {
    db.close()
  }
})
