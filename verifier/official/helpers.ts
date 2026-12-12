// Known reference, for integration testing only. No model or study outcomes.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRun } from '../../server/runner.ts'
import { proveHelper, synthesize, closure } from '../../server/lemmas.ts'
import { Knowledge } from '../../server/knowledge.ts'
import { root } from './pins.ts'
import { transfer } from './transfer.ts'

const run = createRun({
  problem: 'OeisA158110.a_0',
  policy: 'adaptive',
  engine: 'proof',
  minutes: 60,
  budget: 6,
  agents: 3,
})
const target = run.target
const result = await proveHelper(
  target,
  {
    statement: 'PowerSeries.constantCoeff (OeisA158110.logSeries 2 3) = 0',
    proof: 'simp [OeisA158110.logSeries, PowerSeries.constantCoeff_mk]',
    dependencies: [],
  },
  [],
)
assert.ok(result.ok, result.log)
const first = result.lemma
console.log('Checked constant coefficient', first.receipt.audit)
assert.throws(() => closure(target, [{ ...first, proof: 'skip' }], [first.id]))
const step = await proveHelper(
  target,
  {
    statement: 'PowerSeries.HasSubst (OeisA158110.logSeries 2 3)',
    proof: 'exact PowerSeries.HasSubst.of_constantCoeff_zero ' + first.symbol,
    dependencies: [first.id],
  },
  [first],
)
assert.ok(step.ok, step.log)
const second = step.lemma
console.log('Checked dependency', second.receipt.audit)
const proof = [
  'unfold OeisA158110.a',
  "rw [PowerSeries.coeff_subst' " + second.symbol + ', finsum_eq_single _ 0]',
  '· simp',
  '· intro d hd',
  '  rw [PowerSeries.coeff_zero_eq_constantCoeff_apply, map_pow, ' +
    first.symbol +
    ', zero_pow hd, smul_zero]',
].join('\n')
const library = [first, second]
const final = await synthesize(run, library, [second.id], proof)
assert.ok(final.ok, final.log)
assert.equal(final.ablations.length, 2)
for (const test of final.ablations) assert.ok(test.required, test.log)
console.log('Official checker accepted the reference with both helpers and rejected each deletion.')
const output = resolve(root, 'results')
mkdirSync(output, { recursive: true })
writeFileSync(
  resolve(output, 'helpers.json'),
  JSON.stringify({ target: target.id, library, proof, final }, null, 2) + '\n',
)

// Reopen a fresh database so no result can leak from the user's personal library.
const temp = mkdtempSync(resolve(root, 'fixture-'))
const path = resolve(temp, 'memory.sqlite')
try {
  const firstRun = new Knowledge(path)
  try {
    firstRun.save(target, library, [second.id])
    firstRun.record(
      target,
      run.id,
      4,
      [first.id, second.id],
      new Set(final.ablations.filter((a) => a.required).map((a) => a.id)),
    )
  } finally {
    firstRun.close()
  }
  const nextRun = new Knowledge(path)
  try {
    const [hit] = nextRun.search(target, second.statement)
    assert.equal(hit.lemma.id, second.id)
    assert.equal(hit.used, 1)
    assert.equal(hit.offered, 1)
    const experiment = await transfer(nextRun)
    assert.deepEqual(
      experiment.ids,
      library.map((h) => h.id),
    )
    writeFileSync(resolve(output, 'transfer.json'), JSON.stringify(experiment, null, 2) + '\n')
    console.log('Rechecked both helpers, proved a different target and rejected both deletions.')
  } finally {
    nextRun.close()
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
