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
const scope = (t: Task) => {
  if (t.opens) {
    assert(t.split === 'Valid' && (t.stratum === 'putnam' || t.stratum === 'proofnet'))
    assert(t.opens.every((s) => /^open(?: [A-Za-z][\w.]*)+$/.test(s)))
    return t.opens.join('\n')
  }
  return t.split === 'Valid' ? 'open scoped Real Nat Topology Polynomial' : 'open scoped Nat Real'
}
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
export type LimitRecord = { code: 1; out: string; source: string }
export class DeclarationLimit extends Error {
  record: LimitRecord
  constructor(record: LimitRecord) {
    super('Checker resource fault')
    this.record = record
  }
}
// A declaration-level deterministic timeout can leave no kernel constant.
// Never treat the trailing audit message as a proof or a tactic rejection.
export function declarationTimeout(
  code: string,
  result: { code: number; out: string },
): LimitRecord | undefined {
  if (result.code !== 1 || Buffer.byteLength(result.out) > 2 ** 20) return
  const lines = code.trimEnd().split('\n')
  const header = lines.findIndex((l) => l.startsWith('theorem candidate ')) + 1
  if (
    !header ||
    lines.at(-2) !== 'example : PSGoal := @candidate' ||
    lines.at(-1) !== '#print axioms candidate'
  )
    return
  try {
    const ms = result.out
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
    if (
      !ms.every(
        (m) =>
          m.fileName === 'Helper.lean' &&
          typeof m.data === 'string' &&
          Number.isInteger(m.pos.line),
      )
    )
      return
    const at = ms.findIndex(
      (m) =>
        m.severity === 'error' &&
        m.pos.line === header &&
        m.kind === 'runtime.maxHeartbeats' &&
        m.data.startsWith('(deterministic) timeout at ') &&
        m.data.includes('maximum number of heartbeats (4000000) has been reached'),
    )
    const missing = ms.findIndex(
      (m) =>
        m.severity === 'error' &&
        m.pos.line === lines.length - 1 &&
        m.data === "(kernel) unknown constant 'candidate'",
    )
    // A recursion failure raised by a declaration linter is also
    // inconclusive even when Lean printed an ordinary axiom list.
    const linter = ms.findIndex(
      (m) =>
        m.severity === 'error' &&
        m.pos.line === header &&
        m.pos.column === 0 &&
        /^linter Lean\.Linter\.[A-Za-z0-9_]+ failed: maximum recursion depth has been reached/.test(
          m.data,
        ),
    )
    const audit = ms.findIndex(
      (m) =>
        m.severity === 'information' &&
        m.pos.line === lines.length &&
        m.pos.column === 0 &&
        m.data.startsWith("'candidate' depends on axioms: ["),
    )
    if ((at < 0 || missing <= at) && (linter < 0 || audit <= linter)) return
    return { code: 1, out: result.out, source: sha(code) }
  } catch {
    return
  }
}

// A bounded tactic can exhaust Lean's deterministic limits while the worker
// continues normally. Only classify a structured rejection inside the tactic
// with a subsequent audit. This branch can never accept a proof.
export function boundedInspection(code: string, result: { code: number; out: string }) {
  try {
    return inspect(code, 'candidate', result)
  } catch (error) {
    if (
      result.code !== 1 ||
      /(out of memory|timed out|stack overflow|killed process|interrupted)/i.test(result.out)
    )
      throw error
    const timeout = declarationTimeout(code, result)
    if (timeout) throw new DeclarationLimit(timeout)
    const messages = result.out
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const lines = code.trimEnd().split('\n')
    const start = lines.findIndex((s) => s.startsWith('theorem candidate ')) + 1
    const stop =
      lines.findIndex((s) => s.startsWith('example : PSGoal') || s === '#print axioms candidate') +
      1
    if (
      !start ||
      stop <= start ||
      !messages.every(
        (m) =>
          m.fileName === 'Helper.lean' &&
          typeof m.data === 'string' &&
          Number.isInteger(m.pos?.line),
      )
    )
      throw error
    const limits = messages.filter(
      (m) =>
        m.severity === 'error' &&
        m.pos.line > start &&
        m.pos.line < stop &&
        ((m.kind === 'runtime.maxRecDepth' &&
          m.data.startsWith('maximum recursion depth has been reached')) ||
          (m.kind === 'nested.runtime.maxRecDepth' &&
            m.data.includes(
              'failed with a nested error:\nmaximum recursion depth has been reached',
            )) ||
          (m.kind === 'nested.runtime.maxHeartbeats' &&
            m.data.includes('failed with a nested error:\n') &&
            m.data.includes('deterministic') &&
            m.data.includes('timeout')) ||
          (m.kind === 'runtime.maxHeartbeats' &&
            m.data.includes('deterministic') &&
            m.data.includes('timeout'))),
    )
    const reports = messages.filter(
      (m) =>
        m.severity === 'information' &&
        m.pos.line === lines.length &&
        m.pos.column === 0 &&
        !m.caption &&
        m.data.startsWith("'candidate' depends on axioms: ["),
    )
    if (
      !limits.length ||
      reports.length !== 1 ||
      messages.indexOf(reports[0]) <= messages.indexOf(limits[0])
    )
      throw error
    const failure = inspectHelper(code, 'candidate', result.code, result.out)
    if (failure.ok) throw error
    return {
      ok: false as const,
      log: failure.log,
      limit: String(limits[0].kind),
      source: sha(code),
    }
  }
}
export async function verify(t: Task, submission: Submission, ms = 180000, bounded = false) {
  const p = lockedPanel()
  const fixed = p.chosen.find((x) => x.id === t.id)
  assert.deepEqual(t, fixed, 'Task differs from sealed benchmark')
  assert(t.split === 'Valid', 'Holdout sealed')
  const code = candidate(t, submission)
  const result = await contestWorker(code, ms)
  const checked = bounded ? boundedInspection(code, result) : inspect(code, 'candidate', result)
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
