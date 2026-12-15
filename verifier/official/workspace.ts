// Credential-free product acceptance test, independent of the research panels.
import assert from 'node:assert/strict'
import { examples } from '../../workspace.ts'
import { workspaceService } from '../../server/workspace/service.ts'
import { contestWorker } from '../../server/mathlib.ts'
import { inspectHelper } from '../../server/lemmas.ts'
import { sha } from './pins.ts'

const workspace = workspaceService()
const good = await workspace(
  'repair',
  { id: 'add_swap', proof: examples.add_swap.proof },
  console.log,
)
assert.equal(good.calls, 0)
assert.equal(good.diagnostic?.line, 4)
assert.match(good.diagnostic.message, /Unknown constant `Nat.add_com`/)
assert(good.status === 'verified', JSON.stringify(good))
const { proof, file, sha256, checks } = good.verified
assert.equal(checks, 2)
assert.equal(proof, 'exact Nat.add_comm a b')
assert.equal(sha256, sha(file))
const raw = await contestWorker(file, 240000)
assert(inspectHelper(file, 'add_swap', raw.code, raw.out).ok)
const bad = await workspace(
  'repair',
  { id: 'missing_bound', proof: examples.missing_bound.proof },
  console.log,
)
assert.equal(bad.calls, 0)
assert.equal(bad.diagnostic?.line, 4)
assert.match(bad.diagnostic.message, /Unknown constant `Nat.lt_succ_of_l`/)
assert(bad.status === 'unverified' && !('verified' in bad))
assert.match(bad.reason, /hypothesis/)
console.log({
  checks,
  sha256,
  independentRecheck: true,
  missingHypothesis: bad.status,
  calls: 0,
  repairMs: good.elapsedMs,
  negativeMs: bad.elapsedMs,
})
