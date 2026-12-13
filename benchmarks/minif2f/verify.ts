import assert from 'node:assert/strict'
import { inspectHelper } from '../../server/lemmas.ts'
import { contestWorker, contestWorkerHash } from '../../server/mathlib.ts'
import { proofBody } from '../../server/proofs.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { lockedPanel, type Task } from './panel.ts'

const prelude = [
  'import Mathlib',
  'set_option autoImplicit false',
  'set_option maxHeartbeats 4000000',
]
const scope = (t: Task) =>
  t.split === 'Valid' ? 'open scoped Real Nat Topology Polynomial' : 'open scoped Nat Real'
const property = (t: Task) => 'def PSFamily (n : ℕ) : Prop := ' + t.induction
const base = 'PSFamily 0'
const step = '∀ n : ℕ, PSFamily n → PSFamily (n + 1)'
const join = '@Nat.rec (fun n => PSFamily n) baseCase stepCase'

// This source never solves a problem. For induction it also checks that the
// two hypothetical local helper types really suffice to derive the exact goal.
export function headers(tasks: Task[]) {
  const lines = [...prelude]
  for (const [i, t] of tasks.entries()) {
    lines.push('namespace PSCheck' + i, scope(t), 'def PSGoal : Prop := ' + t.proposition)
    if (t.induction)
      lines.push(
        property(t),
        'example (baseCase : ' + base + ') (stepCase : ' + step + ') : PSGoal := ' + join,
      )
    lines.push('end PSCheck' + i)
  }
  lines.push('theorem panelReady : True := by trivial', '#print axioms panelReady', '')
  return lines.join('\n')
}
export type Submission =
  | { kind: 'direct'; proof: string }
  | { kind: 'base' | 'step'; proof: string }
  | { kind: 'combine'; base: string; step: string }
const indent = (s: string, n = 2) =>
  proofBody(s)
    .split('\n')
    .map((x) => ' '.repeat(n) + x)
    .join('\n')
export function candidate(t: Task, submission: Submission) {
  const lines = [...prelude, scope(t), 'def PSGoal : Prop := ' + t.proposition]
  if (submission.kind !== 'direct') {
    assert(t.induction, 'No induction route')
    lines.push(property(t))
  }
  if (submission.kind === 'direct') {
    lines.push('theorem candidate ' + t.statement + ' := by', indent(submission.proof))
  } else if (submission.kind === 'combine') {
    lines.push(
      'theorem candidate : PSGoal := by',
      '  have baseCase : ' + base + ' := by',
      indent(submission.base, 4),
      '  have stepCase : ' + step + ' := by',
      indent(submission.step, 4),
      '  exact ' + join,
    )
  } else {
    lines.push(
      'theorem candidate : ' + (submission.kind === 'base' ? base : step) + ' := by',
      indent(submission.proof),
    )
  }
  if (submission.kind === 'direct' || submission.kind === 'combine')
    lines.push('example : PSGoal := @candidate')
  lines.push('#print axioms candidate', '')
  return lines.join('\n')
}
export function inspect(code: string, name: string, result: { code: number; out: string }) {
  if (
    /(?:out of memory|timed out|timeout at|maximum (?:recursion depth|heartbeats)|stack overflow|killed process|interrupted)/i.test(
      result.out,
    )
  )
    throw Error('Checker resource fault')
  const outcome = inspectHelper(code, name, result.code, result.out)
  if (!outcome.ok) return { ok: false as const, log: outcome.log }
  // Use a distinct receipt namespace. No benchmark proof is an OMA submission.
  return {
    ok: true as const,
    log: outcome.log,
    receipt: {
      kind: 'miniF2F' as const,
      source: sha(code),
      worker: contestWorkerHash,
      pins: versions,
      audit: outcome.receipt.audit,
    },
  }
}
export async function verify(t: Task, submission: Submission, ms = 180000) {
  const p = lockedPanel()
  const fixed = p.chosen.find((x) => x.id === t.id)
  assert.deepEqual(t, fixed, 'Task differs from sealed benchmark')
  assert(t.split === 'Valid', 'Holdout sealed')
  const code = candidate(t, submission)
  const checked = inspect(code, 'candidate', await contestWorker(code, ms))
  const final = submission.kind === 'combine' || submission.kind === 'direct'
  return {
    ...checked,
    stage: submission.kind,
    solved: checked.ok && final,
    target: t.statementHash,
    panel: p.seal.digest,
  }
}
export async function typecheck() {
  const p = lockedPanel(),
    code = headers(p.chosen)
  const start = performance.now()
  const out = inspect(code, 'panelReady', await contestWorker(code, 300000))
  if (!out.ok) throw Error('Statement preflight failed: ' + out.log)
  return {
    digest: p.seal.digest,
    checked: p.chosen.length,
    staged: p.seal.staged,
    elapsedMs: Math.round(performance.now() - start),
    receipt: out.receipt,
  }
}
