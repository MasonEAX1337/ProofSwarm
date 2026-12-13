import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { contestWorker } from '../../server/mathlib.ts'
import { extract, lockedPanel, conflict, sources, hash, type Task } from './panel.ts'
import { candidate, headers, inspect, boundedInspection } from './verify.ts'

export const seed = 'proofswarm-contest-20261213-v1'
const rank = (t: Task) => sha(seed + '|' + t.statementHash)
export function cohort(pool: Task[], prior: Task[]) {
  const available = pool.filter((t) => t.split === 'Valid' && !prior.some((x) => conflict(t, x)))
  const bucket = (...names: string[]) =>
    available
      .filter((t) => names.includes(t.stratum))
      .sort((a, b) => {
        // Exam position is a difficulty proxy, never a prediction.
        const index = (t: Task) =>
          t.stratum === 'amc' ? Number(t.id.match(/_p(\d+)/)?.[1] ?? 0) : 0
        return index(b) - index(a) || (rank(a) < rank(b) ? -1 : 1)
      })
  const amc = bucket('amc')
  const order = [bucket('aime'), bucket('imo'), amc, bucket('algebra', 'numbertheory'), amc]
  const picked: Task[] = []
  while (order.some((q) => q.length)) {
    for (const q of order) {
      const t = q.shift()
      if (t && !picked.some((x) => conflict(t, x))) picked.push(t)
    }
  }
  return picked
}
export function contest() {
  const prior = lockedPanel()
  const tasks = cohort(extract(sources().Valid, 'Valid').rows, prior.chosen)
  assert.equal(tasks.length, 78)
  const records = tasks.map(({ statementHash, sourceHash, family, stratum }) => ({
    statementHash,
    sourceHash,
    family,
    stratum,
  }))
  const digest = hash({ seed, prior: prior.seal.digest, records })
  return { tasks, digest, prior: prior.seal.digest }
}
export async function preflight() {
  const { tasks, digest } = contest()
  const code = headers(tasks)
  const result = inspect(code, 'panelReady', await contestWorker(code, 300000))
  assert(result.ok, result.log.slice(0, 400))
  return { digest, checked: tasks.length, receipt: result.receipt }
}
export async function checkDirect(t: Task, proof: string, ms: number, observeMemory = false) {
  assert.equal(t.split, 'Valid', 'Holdout sealed')
  const { tasks, digest } = contest()
  assert.deepEqual(
    tasks.find((x) => x.statementHash === t.statementHash),
    t,
    'Outside the fresh cohort',
  )
  const code = candidate(t, { kind: 'direct', proof })
  const out = boundedInspection(code, await contestWorker(code, ms, observeMemory))
  return { ...out, target: t.statementHash, source: sha(code), panel: digest }
}
