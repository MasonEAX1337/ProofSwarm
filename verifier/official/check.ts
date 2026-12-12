import { strict as assert } from 'node:assert'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { checkMathlib, mathlibReady } from '../../server/mathlib.ts'
import { byId, official, replayCode, browse, moduleContext } from '../../server/official.ts'
import { createRun, drive } from '../../server/runner.ts'
import { root } from './pins.ts'
import { finiteStep } from '../../shared.ts'

const results = resolve(root, 'results')
mkdirSync(results, { recursive: true })
rmSync(resolve(results, 'witness-search.json'), { force: true })
for (const t of official) rmSync(resolve(results, t.id + '.json'), { force: true })
assert.ok(await mathlibReady(), 'Run npm run mathlib:setup and npm run mathlib:build')
assert.equal(byId('OeisA119591.conjecture')?.official?.target, 'type_of% @OeisA119591.conjecture')
assert.ok(moduleContext('OeisA158110.a_0')?.includes('def logSeries'))
assert.equal(browse('', 'All', 0).total, 3697)
assert.equal(browse('', 'Open', 0).total, 1719)
console.log(
  'Indexed',
  browse('', 'All', 0).total,
  'targets including',
  browse('', 'Open', 0).total,
  'open problems',
)

for (const t of official) {
  const r = createRun({
    problem: t.id,
    engine: 'reference',
    policy: 'single',
    minutes: 10,
    agents: 1,
    budget: 1,
  })
  await drive(r, () => {})
  const a = r.attempts[0]
  console.log(t.id, r.status, a.log)
  assert.equal(r.status, 'Verified', r.reason)
  assert.ok(a.receipt)
  writeFileSync(resolve(results, t.id + '.json'), JSON.stringify(a.receipt, null, 2) + '\n')
  console.log('PROOFSWARM_RECEIPT ' + JSON.stringify(a.receipt))
}

const warmup = official.find((t) => t.field === 'Warmup')!
const incomplete = replayCode(warmup.id).split(' := by\n')[0] + ' := by\n  skip\n'
const negative = await checkMathlib(warmup, incomplete, 300000)
console.log('Negative control', negative.log)
assert.ok(
  !negative.ok && negative.log.includes('unsolved goals'),
  'Expected an unsolved Lean goal.',
)

// Regenerate the finite certificate from scratch, without giving the worker the reference file.
const search = createRun({
  problem: finiteStep,
  engine: 'repair',
  policy: 'single',
  minutes: 10,
  agents: 1,
  budget: 4,
})
await drive(search, () => {})
for (const a of search.attempts) console.log(a.notes, a.state, a.log?.slice(0, 250))
assert.equal(search.status, 'Verified', search.reason)
assert.deepEqual(
  search.attempts.map((a) => a.state),
  ['pruned', 'pruned', 'verified'],
)
assert.equal(search.attempts.at(-1)?.code, replayCode(finiteStep))
writeFileSync(resolve(results, 'witness-search.json'), JSON.stringify(search, null, 2) + '\n')
