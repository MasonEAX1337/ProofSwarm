import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { contestWorker } from '../../server/mathlib.ts'
import { candidate, inspect } from './verify.ts'
import { conflict, extract, lockedPanel, hash, type Task } from './panel.ts'
import { contest } from './contest.ts'
import { scalingPanel } from './scaling-panel.ts'
import {
  escalationPanel,
  examBand,
  putnamPool,
  boundChecker,
  preflight,
} from './escalation-panel.ts'

const seed = 'proofswarm-third-attempt-1'
const rank = (t: Task) => sha(seed + '|' + t.statementHash)
const order = (a: Task, b: Task) => (rank(a) < rank(b) ? -1 : 1)
export function thirdPanel() {
  const previous = escalationPanel()
  const seen = [
    ...lockedPanel().chosen,
    ...contest().tasks,
    ...scalingPanel().tasks,
    ...previous.tasks,
  ]
  const buckets: { early: Task[]; late: Task[] } = { early: [], late: [] }
  const available = putnamPool().sort(
    (a, b) => a.statement.length - b.statement.length || order(a, b),
  )
  for (const t of available) {
    // putnam_2008_a6 leaves the universe of G undetermined on Lean 4.33.1.
    // Exclude the exact incompatible header before any generation or sealing.
    if (t.statementHash === 'fb9e45d6acd43c249b8e099d1ba2841e4d243bc104b3851a6b385ec1505e6d23')
      continue
    if (seen.some((o) => conflict(t, o))) continue
    assert(t.split === 'Valid' && t.opens && !t.induction)
    buckets[examBand(t)].push(t)
    seen.push(t)
  }
  const early = buckets.early.slice(0, 48).sort(order),
    late = buckets.late.slice(0, 72).sort(order)
  assert(early.length === 48 && late.length === 72)
  const tasks = Array.from({ length: 24 }, (_, i) =>
    [...early.slice(2 * i, 2 * i + 2), ...late.slice(3 * i, 3 * i + 3)].sort(order),
  ).flat()
  return {
    tasks,
    digest: hash({ seed, previous: previous.digest, tasks }),
    candidates: buckets.early.length + buckets.late.length,
  }
}
export const thirdChecker = () => boundChecker(thirdPanel())
// Check that each exact math name admitted by the guard is real in this
// Mathlib revision. Deleting the tactic body must still fail.
export async function mathControls() {
  const [t] = extract(
    'theorem algebra_fixture (x : ℕ) (p q : Polynomial ℕ) : Polynomial.eval x (p + q) = Polynomial.eval x p + Polynomial.eval x q := by\n  sorry',
    'Valid',
  ).rows
  const proof = [
    'have _ := Polynomial.eval_C (x := x) (a := x)',
    'have _ := Polynomial.eval_X (x := x)',
    'have _ := Polynomial.eval_mul (x := x) (p := p) (q := q)',
    'have _ := Polynomial.eval_pow (x := x) (p := p) (n := 2)',
    'let _ := MvPolynomial.eval (fun _ : ℕ => x) (0 : MvPolynomial ℕ ℕ)',
    'let _ := Matrix.trace (0 : Matrix (Fin 2) (Fin 2) ℕ)',
    'show Polynomial.eval x (p + q) = _',
    'rw [Polynomial.eval_add]',
  ].join('\n')
  for (const body of [proof, 'skip']) {
    const code = candidate(t, { kind: 'direct', proof: body })
    const v = inspect(code, 'candidate', await contestWorker(code, 120000))
    assert.equal(v.ok, body === proof, v.log.slice(0, 500))
    if (!v.ok) assert.match(v.log, /unsolved goals/)
  }
  return { accepted: 1, rejected: 1 }
}
if (import.meta.main) {
  assert(process.argv.length === 3 && process.argv[2] === 'preflight')
  console.log(
    JSON.stringify({ ...(await preflight(thirdPanel())), controls: await mathControls() }, null, 2),
  )
}
