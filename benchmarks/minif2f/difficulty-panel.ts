import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { conflict, lockedPanel, hash, type Task } from './panel.ts'
import { contest } from './contest.ts'
import { scalingPanel } from './scaling-panel.ts'
import { thirdPanel } from './third-panel.ts'
import {
  putnamPool,
  escalationPanel,
  examBand,
  preflight,
  boundChecker,
} from './escalation-panel.ts'

// Count an interrupted turn as exposed. The CLI also verifies this boundary
// against the previous journal (including the terminal reservation).
export const exposedCount = 83
const seed = 'proofswarm-forecast-7-1'
const order = (a: Task, b: Task) =>
  sha(seed + a.statementHash) < sha(seed + b.statementHash) ? -1 : 1
export function difficultyPanel() {
  const prior = thirdPanel()
  const seen = [
    ...lockedPanel().chosen,
    ...contest().tasks,
    ...scalingPanel().tasks,
    ...escalationPanel().tasks,
    ...prior.tasks.slice(0, exposedCount),
  ]
  const groups: { early: Task[]; late: Task[] } = { early: [], late: [] }
  for (const t of putnamPool().sort(
    (a, b) => a.statement.length - b.statement.length || order(a, b),
  )) {
    if (
      t.statementHash === 'fb9e45d6acd43c249b8e099d1ba2841e4d243bc104b3851a6b385ec1505e6d23' ||
      seen.some((s) => conflict(t, s))
    )
      continue
    assert(t.split === 'Valid' && t.opens && !t.induction)
    groups[examBand(t)].push(t)
    seen.push(t)
  }
  assert(groups.early.length === 27 && groups.late.length === 70)
  const early = groups.early.splice(0, 16).sort(order),
    late = groups.late.splice(0, 24).sort(order)
  const tasks = Array.from({ length: 8 }, (_, i) =>
    [...early.slice(i * 2, i * 2 + 2), ...late.slice(i * 3, i * 3 + 3)].sort(order),
  ).flat()
  tasks.push(...groups.early.concat(groups.late).sort(order))
  return {
    tasks,
    candidates: tasks.length,
    digest: hash({ seed, prior: prior.digest, exposedCount, tasks }),
  }
}
export const difficultyChecker = () => boundChecker(difficultyPanel())
if (import.meta.main) {
  assert(process.argv.length === 3 && process.argv[2] === 'preflight')
  console.log(JSON.stringify(await preflight(difficultyPanel()), null, 2))
}
