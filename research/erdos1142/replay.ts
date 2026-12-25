import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { BudgetLedger } from '../../server/forecast/ledger.ts'
import { runner } from '../../server/campaign/service.ts'
import { assertPinned, sha } from '../../verifier/official/pins.ts'
import { independent } from '../../benchmarks/campaign/independent.ts'
import { direct } from '../../server/campaign/assembly.ts'
import { identityQuery, query, term, type Query } from '../../server/campaign/ladder-lean.ts'
import { certificate, id, goal, digest } from './certificate.mjs'

const target = {
  id,
  decl: id,
  goal,
  module: 'FormalConjectures.ErdosProblems.«1142»',
  context: '',
  family: 'Erdos1142',
  difficulty: 32,
}
const code = certificate()
const workers = new Set<string>()
function check(label: string, q: Query, expected?: RegExp) {
  const r = independent(q, 'adaptive', true)
  assert(!workers.has(r.worker) && r.worker && !r.memory && !r.deadline)
  workers.add(r.worker)
  assert.equal(r.source, sha(q.code))
  assert.equal(r.ok, !expected, r.log)
  if (expected) assert.match(r.log, expected)
  if (q.kind === 'term') assert.equal(r.used, true)
  console.log('PASS', label, expected ? 'rejected as expected' : r.log.slice(0, 160))
}
assertPinned()
mkdirSync('.data/forecast', { recursive: true })
const db = new BudgetLedger('.data/forecast/dashboard.sqlite')
try {
  await runner(db).run('bounded-1142-replay', async () => {
    console.log('Original SHA-256', digest)
    check('statement identity', identityQuery(target))
    check('archived proof', query(target, code))
    check('fresh confirmation', query(target, code))
    check('both proof-term dependencies', term(target, code, 2))
    check('blank proof', query(target, direct(target, 'skip')), /unsolved goals/i)
    const opt = 'set_option maxHeartbeats 4000000 in\n'
    const parts = code.split(opt)
    assert.equal(parts.length, 4)
    for (const i of [1, 2]) {
      const cut = parts.filter((_, j) => j !== i).join(opt)
      check(
        'delete psFact' + i,
        query(target, cut),
        new RegExp('unknown identifier .psFact' + i, 'i'),
      )
    }
  })
} finally {
  db.close()
}
