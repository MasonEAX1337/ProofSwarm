import assert from 'node:assert/strict'
import { join } from 'node:path'
import { sha } from '../../verifier/official/pins.ts'
import { hash } from '../../server/campaign/manifest.ts'
import { read, root } from '../../server/campaign/store.ts'
import { helper, type Target } from '../../server/campaign/assembly.ts'
import type { Card } from '../../server/campaign/director.ts'
import type { Query } from '../../server/campaign/ladder-lean.ts'

type Evidence = { source: string; checks: string[] }
type Receipt = {
  q: Query
  fresh: boolean
  v: { ok: boolean; worker: string; source: string; log: string; memory?: unknown }
}

// Input receipts are pinned as a set. Reconstruct the deletion query for this
// exact theorem and import. Only the statement is eligible for a writer prompt.
export function verifiedStatement(target: Target, evidence: Evidence, rows: Receipt[]) {
  assert.equal(rows.length, 3)
  assert.deepEqual(
    rows.map((x) => hash(x)),
    evidence.checks,
  )
  const [first, replay, deletion] = rows
  assert.deepEqual(first.q, replay.q)
  assert.equal(first.q.id, target.id)
  assert.equal(first.q.kind, 'helper')
  assert.equal(first.v.source, evidence.source)
  assert.equal(new Set(rows.map((r) => r.v.worker)).size, 3)
  for (const [i, { v, q, fresh }] of rows.entries()) {
    assert(v.worker && !v.memory && v.source === sha(q.code))
    assert.equal(fresh, i !== 0)
    assert.equal(v.ok, i !== 2)
  }
  const m = first.q.code.match(/\ntheorem psFact1 : (.+) := by\n/)
  assert(m)
  const statement = m[1]
  const blank = helper(target, { target: hash(target), facts: [statement], proof: '' }, 0, 'skip')
  assert.deepEqual(deletion.q, { ...first.q, code: blank })
  assert.match(deletion.v.log, /unsolved goals/)
  return statement
}

export function divisorHistory(target: Target): Card[] {
  const base = join(root, 'checks', 'families', 'live')
  const current = join(root, 'checks', 'divisor-identity', 'offline')
  const prior = read(join(base, 'verification.json'))
  assert.equal(hash(prior), '0ca6ec1c8593f43a5c4d9018796710eb5767d50429e617b4ab59ad447df11d8b')
  const added = read(join(current, 'gap.json'))
  assert.equal(hash(added), 'c691825a074bdffc2a0878493aeb93c40b824601fc4ab3dc422bc642634e2ce0')
  const items: { folder: string; name: string; proof: Evidence }[] = prior.claims.map(
    ({ name, source, receipt }: { name: string; source: string; receipt: string[] }) => ({
      folder: base,
      name,
      proof: { source, checks: receipt },
    }),
  )
  items.push({ folder: current, name: 'gap', proof: added })
  return items.map(({ folder, name, proof }, i) => {
    const rows = proof.checks.map((d) => read(join(folder, name + '-' + d + '.json')))
    const fact = verifiedStatement(target, proof, rows)
    return {
      id: 'b' + (i + 1),
      mode: 'challenge',
      sources: [],
      status: 'symbolic_checked',
      feedback:
        'Previously verified Lean statement. Treat it as background. ' +
        fact +
        ' Source ' +
        proof.source,
    }
  })
}
