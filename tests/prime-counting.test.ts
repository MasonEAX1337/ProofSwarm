import { test } from 'node:test'
import assert from 'node:assert/strict'
import { soloFirst } from '../server/campaign/solo-first.ts'
import { splitPlan } from '../server/campaign/assembly.ts'
import { countingReduction } from '../server/campaign/exploration.ts'
import { BudgetLedger } from '../server/forecast/ledger.ts'
import { ladder, replayLedger, type IO, type Plan } from '../server/campaign/ladder.ts'
import { meter, model, formatSchema } from '../benchmarks/minif2f/threads.ts'
import { hash } from '../server/campaign/manifest.ts'
import { sha } from '../verifier/official/pins.ts'
import {
  counting,
  countingSupport,
  signatureNames,
  parseSignatures,
  weightSearch,
  weightEvidence,
} from '../server/campaign/prime-counting.ts'

const t = { ...soloFirst.target, family: 'fixture' }
const pair = '∀ u : ℕ, ∃ a b : ℕ, Nat.Prime a ∧ Nat.Prime b ∧ u < a ∧ 5 * a < 3 * b ∧ b < 2 * a'
const prepared = (s: string) => splitPlan(t, 'exact psFact1', [s])!
test('ask for jumps at unbounded primes, keep both strict endpoints and check every logical link', () => {
  const route = countingReduction(t, prepared(pair))!
  const fact =
    '∀ B : ℕ, ∃ q : ℕ, Nat.Prime q ∧ B < q ∧ Nat.primeCounting (q / 2) < Nat.primeCounting ((3 * q - 1) / 5)'
  assert.deepEqual(route.split.facts, [fact])
  assert.equal(route.split.target, prepared(pair).target)
  assert.match(route.split.proof, /psFact1 \(2 \* B\)/)
  assert(route.split.proof.includes('have psWindow : ' + pair))
  assert(route.split.proof.endsWith('exact psWindow'))
  assert.deepEqual(splitPlan(t, route.split.proof, [fact]), route.split)
  assert(route.control.includes('∃ N : ℕ, ∀ n : ℕ, N ≤ n'))
  assert(route.control.includes('(' + fact + ') ↔ (' + pair + ')'))
  assert(route.control.includes('Nat.primesLE'))
})
test('abstain on swapped or closed endpoints, shadowed variables, mismatched target or non-singleton split', () => {
  for (const s of [
    pair.replace('5 * a', '5 * b'),
    pair.replace('b < 2', 'b ≤ 2'),
    pair.replace('5 *', '6 *'),
    pair.replaceAll(/\bb\b/g, 'a'),
    'True ∨ False',
  ])
    assert.equal(countingReduction(t, prepared(s)), null)
  assert.equal(
    countingReduction(t, splitPlan(t, 'exact ⟨psFact1, psFact2⟩', [pair, '2 = 2'])!),
    null,
  )
  assert.throws(() => countingReduction(t, { ...prepared(pair), target: 'stale' }))
})

test('select a balanced periodic weight only if it clears the actual interval ratio', () => {
  const w = weightSearch(3, 2, 2)
  assert(w)
  assert.deepEqual(w.divisors, [2, 3, 5])
  assert.equal(w.period, 30)
  assert.equal(w.cutoff, 6)
  for (let i = 0; i < 5000; i++) {
    const value: number =
      i + Math.floor(i / w.period) - w.divisors.reduce((s, d) => s + Math.floor(i / d), 0)
    assert(value === 0 || value === 1)
    if (i > 0 && i < w.cutoff) assert.equal(value, 1)
  }
  assert.equal(weightSearch(3, 2, 2, 29), null)
  assert.equal(weightSearch(199, 100, 2), null)
  assert.throws(() => weightSearch(0, 1, 2))
  const c = weightEvidence(t, w)
  assert(c.includes('∀ n : ℕ'))
  assert(c.includes('n / 30'))
  assert(c.endsWith('#print axioms psWeight\n'))
  assert.throws(() => weightEvidence(t, { ...w, period: 12 }))
})

test('signature evidence is tied to each requested Lean name, position and successful exit', () => {
  const rows = signatureNames.map((name, i) => ({
    fileName: 'Helper.lean',
    pos: { line: i + 3, column: 0 },
    severity: 'information',
    data: name + ' : test',
  }))
  const render = (a: typeof rows) => a.map((r) => JSON.stringify(r)).join('\n')
  assert.equal(parseSignatures(0, render(rows)), rows.map((r) => r.data).join('\n'))
  assert.throws(() => parseSignatures(1, render(rows)))
  for (const invalid of [
    rows.slice(1),
    [...rows, rows[0]],
    [{ ...rows[0], data: 'stale : test' }, ...rows.slice(1)],
    [{ ...rows[0], fileName: 'Other.lean' }, ...rows.slice(1)],
  ])
    assert.throws(() => parseSignatures(0, render(invalid)))
})

async function trial(mode: string) {
  let now = 1000
  const db = new BudgetLedger(':memory:', () => now)
  const parent = prepared(
    '∀ u : ℕ, ∃ p q : ℕ, Nat.Prime p ∧ Nat.Prime q ∧ u < p ∧ 4 * p < 3 * q ∧ q < 2 * p',
  )
  const reduced = countingReduction(t, parent)!
  const p: Plan = {
    study: counting.key,
    targets: [t],
    feedback: 'counterexamples-v2',
    countingParent: parent,
    handoff: {
      split: mode === 'stale' ? parent : reduced.split,
      source: 'a'.repeat(64),
      parent: 'b'.repeat(64),
      threads: ['old'],
    },
    controls: 'test',
    policy: 'test',
    environment: { model, cli: 'fixture', revision: 'fixture', image: 'fixture' },
  }
  const expected = await countingSupport(t, parent, reduced.split, async (q) => ({
    ok: true,
    worker: 'test',
    source: sha(q.code),
    log: q.kind === 'signatures' ? 'checked signature list' : 'checked',
  }))
  assert(expected)
  p.supportDigest = mode === 'drift' ? '0'.repeat(64) : sha(expected)
  const prompts: string[] = []
  let w = 0
  const io: IO = {
    async write(session, prompt, reset) {
      assert(session.endsWith('/specialist'))
      assert.equal(reset, prompts.length === 0)
      prompts.push(prompt)
      const n = prompts.length
      if (mode === 'time') now += 5500000
      const totalTokens = mode === 'overshoot' ? 390001 : 17000
      return {
        proof: mode === 'win' && n === 4 ? 'rfl' : 'exact bad' + n,
        thread: mode === 'old' ? 'old' : 'new',
        model,
        effort: 'xhigh',
        turn: String(n),
        schema: hash(formatSchema('tactics')),
        usage:
          mode === 'unknown'
            ? undefined
            : meter.parse({
                inputTokens: totalTokens - 1000,
                cachedInputTokens: 0,
                outputTokens: 1000,
                reasoningOutputTokens: 850,
                totalTokens,
              }),
      }
    },
    async check(q) {
      const result = { worker: String(++w), source: sha(q.code) }
      if (q.kind === 'signatures') return { ...result, ok: true, log: 'checked signature list' }
      if (q.code.includes('theorem psWeight') && mode === 'weight')
        return { ...result, ok: false, log: 'failed' }
      const bad = q.code.match(/exact bad(\d)/)
      if (bad) {
        assert(q.countErrors)
        return {
          ...result,
          ok: false,
          log: 'failed',
          errors: mode === 'flat' ? 3 : mode === 'timeout' ? null : 7 - Number(bad[1]),
          feedback: 'Line 6, column 2: bad step',
        }
      }
      if (q.code.includes('  skip\n')) return { ...result, ok: false, log: 'unsolved goals' }
      if (
        q.code.includes('psFact1') &&
        !q.code.includes('theorem psFact1 ') &&
        !q.code.includes('(psFact1 :') &&
        !q.code.includes('theorem psCountingControl')
      )
        return { ...result, ok: false, log: 'Unknown identifier `psFact1`' }
      return { ...result, ok: true, log: 'checked', ...(q.kind === 'term' ? { used: true } : {}) }
    },
  }
  try {
    const report = await ladder(db, p, io)
    assert.deepEqual(await replayLedger(db, counting.key), report)
    await assert.rejects(ladder(db, p, io))
    return { report, prompts, rows: db.events(counting.key) }
  } finally {
    db.close()
  }
}

test('the counting specialist can use all six funded turns with improving feedback and replay a fourth-turn assembly', async () => {
  const { report, prompts, rows } = await trial('progress')
  assert.equal(prompts.length, 6)
  assert.equal(report.tokens, 102000)
  assert.equal(report.runs[0].reason, 'calls_exhausted')
  assert.match(prompts[0], /Nat.primeCounting/)
  assert.match(prompts[0], /checked signature list/)
  // The wider fixture interval admits a shorter period than the narrow control.
  assert.match(prompts[0], /n \/ 12/)
  assert.doesNotMatch(prompts[0], /n \/ 30/)
  assert(
    !prompts[0].includes(t.goal) &&
      !prompts[0].includes('psWindow') &&
      !prompts[0].includes('psFact1'),
  )
  assert.match(prompts[1], /bad step/)
  for (const r of rows)
    if (r.kind === 'reserve') {
      assert.deepEqual(r.request.caps, { calls: 6, tokens: 390000, seconds: 10800 })
      assert.deepEqual(r.request.runCaps, r.request.caps)
      assert.equal(r.request.width, 1)
      assert.equal(r.request.minSeconds, 5340)
      assert.equal(r.request.perCallTokens, 65000)
    }
  const win = await trial('win')
  assert.equal(win.report.calls, 4)
  assert(win.report.runs[0].assembly && win.report.runs[0].solved)
})
test('two unsuccessful repairs without progress, poor reserves, changed identities and invalid checks stop dispatch', async () => {
  const flat = await trial('flat')
  assert.equal(flat.report.calls, 3)
  assert.equal((await trial('timeout')).report.calls, 3)
  assert.equal(flat.report.runs[0].reason, 'stalled')
  assert.equal((await trial('weight')).report.calls, 0)
  assert.equal((await trial('drift')).report.calls, 0)
  await assert.rejects(trial('stale'))
  assert.equal((await trial('time')).report.calls, 1)
  for (const mode of ['overshoot', 'unknown', 'old']) {
    const { report } = await trial(mode)
    assert.equal(report.calls, 1)
    assert.equal(report.status, 'halted')
    if (mode === 'unknown') assert.equal(report.tokens, null)
  }
})
