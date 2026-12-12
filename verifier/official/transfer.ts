// Engineering control. Derive the first coefficient with lemmas saved for
// the constant coefficient. No prior final proof enters the new certificate.
import assert from 'node:assert/strict'
import { createRun } from '../../server/runner.ts'
import type { Knowledge } from '../../server/knowledge.ts'
import { synthesize } from '../../server/lemmas.ts'

export async function transfer(memory: Knowledge) {
  const run = createRun({
    problem: 'OeisA158110.a_1',
    engine: 'proof',
    policy: 'adaptive',
    agents: 3,
    budget: 4,
    minutes: 60,
  })
  const t = run.target
  assert.ok(t.official && !t.official.reference)
  const query = t.goal + ' ' + 'coeff n (subst (logSeries 2 3) (exp ℚ))'
  const hits = memory.search(t, query)
  assert.equal(hits.length, 2)
  assert.ok(hits.every((h) => h.lemma.origin !== t.id && h.offered === 1 && h.used === 1))
  const replay = await memory.retrieve(t, query)
  const [zero, subst] = replay
  assert.deepEqual(subst.dependencies, [zero.id])
  assert.equal(replay.length, 2)
  const proof = [
    'unfold OeisA158110.a',
    "rw [PowerSeries.coeff_subst' " + subst.symbol + ', finsum_eq_single _ 1]',
    '· norm_num [PowerSeries.coeff_exp, OeisA158110.logSeries, PowerSeries.coeff_mk]',
    '· intro d hd',
    '  rw [PowerSeries.coeff_one_pow, ' + zero.symbol + ']',
    '  by_cases h : d = 0',
    '  · simp [h]',
    '  · rw [zero_pow (show d - 1 ≠ 0 by omega), mul_zero, smul_zero]',
  ].join('\n')
  const result = await synthesize(run, replay, [subst.id], proof)
  assert.ok(result.ok, result.log)
  assert.equal(result.ablations.length, 2)
  for (const deletion of result.ablations) assert.ok(deletion.required, deletion.log)
  const ids = replay.map((h) => h.id)
  memory.record(t, run.id, 1, ids, new Set(ids))
  assert.ok(memory.search(t, query).every((h) => h.used === 2 && h.offered === 2))
  return { problem: t.id, origins: hits.map((h) => h.lemma.origin), ids, proof, result }
}
