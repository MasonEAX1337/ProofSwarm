import assert from 'node:assert/strict'
import { contestWorker } from '../../server/mathlib.ts'
import { fitQuery, parse, proposal, type Fit } from '../../server/workspace/matcher.ts'
import { candidate } from './verify.ts'
import type { Repair } from './premises.ts'
export { parse, proposal, reconstruct, type Fit } from '../../server/workspace/matcher.ts'

export function query(c: Repair) {
  assert(c.task.split === 'Valid' && c.task.opens)
  return fitQuery({
    ...c,
    symbol: 'candidate',
    statement: c.task.statement,
    original: candidate(c.task, { kind: 'direct', proof: c.proof }),
  })
}
export async function probe(c: Repair, ms = 60000) {
  const q = query(c)
  const raw = await contestWorker(q.code, ms)
  const hits = parse(q, raw)
  return { hits, proof: proposal(q, hits) }
}

// Keep all unchecked and partial alternatives. This signal is advisory for
// writers, never a reason to filter the original candidate list.
export function prioritize(c: Repair, hits: Fit[] | null) {
  const priority = (name: string) =>
    hits?.some((h) => h.name === name && h.complete)
      ? 0
      : hits?.some((h) => h.name === name)
        ? 1
        : 2
  return [...c.suggestions].sort((x, y) => priority(x.name) - priority(y.name))
}
