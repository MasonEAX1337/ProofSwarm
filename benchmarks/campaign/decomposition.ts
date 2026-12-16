import assert from 'node:assert/strict'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { runner } from '../../server/campaign/service.ts'
import { readBatch } from '../../server/campaign/scaling.ts'
import { reconstruct, render } from '../../server/campaign/capability.ts'
import { check } from '../../server/campaign/capability-lean.ts'
import { fromRejection, locate, proposed, qualify } from '../../server/campaign/decomposition.ts'
import { sha } from '../../verifier/official/pins.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { root, retain } from '../../server/campaign/store.ts'
import type { Task } from '../minif2f/panel.ts'

export async function screen(db: BudgetLedger) {
  const runs = [...readBatch(db).runs, { id: 'challenge-01', r: reconstruct(db, 'challenge-01') }]
  assert.equal(runs.length, 10)
  const rows = []
  for (const { id, r } of runs) {
    const t = r.plan.target,
      s = r.steps[0],
      proof = s.answer.proof!,
      v = s.check!
    assert(proof && v && !v.ok && sha(render(t, proof)) === v.source)
    const started = Date.now()
    const observed = await locate(t, proof, v)
    const candidate = fromRejection(t, proof, observed)
    const result = candidate ? await qualify(candidate, check) : null
    rows.push({
      id,
      family: sha(t.family),
      source: v.source,
      errors: v.errors,
      sites: observed.sites.length,
      long: proof.length > 6000 || proof.split('\n').length > 100,
      observed,
      candidate,
      result,
      ms: Date.now() - started,
    })
  }
  const expected = rows.find(
    (x) => x.source === '846fb6596deb9f1e8253dd6ca414674370cb51adbcba73adc655382fb9cafc05',
  )
  assert(
    expected?.result?.qualified && expected.candidate?.name === 'hqpos',
    'Missing historical positive',
  )
  return rows
}
export async function controls() {
  const proposition = '∀ (n : ℕ), n + 1 ≠ 0'
  const t: Task = {
    id: 'putnam_1900_a5',
    split: 'Valid',
    tier: 'advanced',
    stratum: 'putnam',
    family: 'synthetic',
    opens: [],
    statement: '(n : ℕ) : n + 1 ≠ 0',
    proposition,
    statementHash: sha(proposition),
    line: 1,
    sourceHash: 's',
    shape: 's',
    induction: null,
  }
  const valid =
    'let m : ℕ := n + 1\nhave hm : m = n + 1 := by rfl\nhave h : hm = hm ∧ 0 < m := by\n  exact missing\nexact Nat.ne_of_gt h.2'
  const rows = []
  for (const proof of [
    valid,
    valid + '\nexact unknown',
    valid.replace('exact Nat.ne_of_gt h.2', 'exact Nat.succ_ne_zero n'),
  ]) {
    const v = await check(render(t, proof))
    const observed = await locate(t, proof, v)
    const gap = fromRejection(t, proof, observed)
    const result = gap ? await qualify(gap, check) : null
    rows.push({ v, observed, gap, result })
  }
  assert(rows[0].result?.qualified && !rows[1].gap && !rows[2].gap)
  const planned = await qualify(proposed(t, 'exact Nat.ne_of_gt psBridge', '0 < n + 1')!, check)
  assert(planned.qualified)
  return { rows, planned }
}
if (import.meta.main) {
  process.umask(0o077)
  assert.deepEqual(process.argv.slice(2), ['screen'])
  const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
  try {
    await runner(db).run('decomposition-screen', async () => {
      const rows = await screen(db)
      const tests = await controls()
      const result = { calls: 0, rows, tests }
      const name = root + '/checks/split-' + hash(result) + '.json'
      retain(name, result)
      console.log({
        name,
        calls: 0,
        attempts: rows.length,
        families: new Set(rows.map((x) => x.family)).size,
        long: rows.filter((x) => x.long).length,
        localized: rows.filter((x) => x.candidate).length,
        qualified: rows.filter((x) => x.result?.qualified).length,
        ms: rows.reduce((n, x) => n + x.ms, 0),
      })
    })
  } finally {
    db.close()
  }
}
