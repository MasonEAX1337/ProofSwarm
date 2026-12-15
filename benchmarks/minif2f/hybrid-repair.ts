import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import type { Receipt, Slot } from './budget-study.ts'
import { localize, type ErrorSite } from './diagnostic-localization.ts'
import type { Task } from './panel.ts'
import { submissionText } from './submissions.ts'
import type { Case } from './targeted-panel.ts'
import { insert } from './targeted-study.ts'
import { candidate } from './verify.ts'

export type Policy = 'hybrid' | 'whole'
export type Repair =
  | { kind: 'whole'; reason: 'no_positions' | 'unconfined'; whole: Slot }
  | { kind: 'targeted'; reason: 'confined'; whole: Slot; targeted: Slot; edit: Case }

const fresh = (text: string): Slot => ({ text, role: 'relay', format: 'attempt', effort: 'medium' })
export function firstAttempt(t: Task) {
  return fresh(
    submissionText(t, undefined, true) +
      '\nWhen an intermediate fact helps, give it a name and an explicit type on one line, such as have h : P := by. Use a direct proof when simpler.',
  )
}

function usable(sites: ErrorSite[] | undefined, proof: string) {
  const lines = proof.split('\n')
  return (
    Array.isArray(sites) &&
    sites.length > 0 &&
    sites.length <= 100 &&
    sites.every(
      (s) =>
        s &&
        [s.line, s.column, s.last].every(Number.isSafeInteger) &&
        s.line >= 0 &&
        s.last >= s.line &&
        s.last < lines.length &&
        s.column >= 0 &&
        s.column <= Array.from(lines[s.line]).length,
    )
  )
}

// Call only with evidence from the authenticated, isolated checker. Absence
// of positions must never opt a legacy record into text-based localization.
export function planRepair(t: Task, panel: string, parent: Receipt): Repair | null {
  const [v] = parent.checks
  if (
    parent.fault ||
    parent.checkerUnknown ||
    parent.integrity ||
    parent.issue ||
    !parent.proof ||
    parent.checks.length !== 1 ||
    !v ||
    v.ok !== false ||
    v.limit ||
    parent.expired ||
    parent.outputLimit ||
    parent.memory ||
    parent.declarationLimit ||
    !v.log.trim()
  )
    return null
  const proof = parent.proof
  assert.equal(v.panel, panel, 'Wrong repair panel')
  assert.equal(v.target, t.statementHash, 'Wrong repair target')
  assert.equal(v.source, sha(candidate(t, { kind: 'direct', proof })), 'Stale repair source')
  assert(!v.receipt)
  const mapped = usable(v.sites, proof)
  const gap = mapped ? localize(t, proof, v) : null
  const feedback = [
    submissionText(t, parent, true),
    'Compiler error locations in the original tactics, with one-based lines and columns. A location does not guarantee that fixing it suffices.',
    JSON.stringify(
      mapped
        ? v.sites!.map((s) => ({ line: s.line + 1, column: s.column + 1, lastLine: s.last + 1 }))
        : [],
    ),
  ]
  if (gap)
    feedback.push(
      'All reported errors point into this local proof. The proposition may be false. The surrounding argument is unverified.',
      JSON.stringify({
        name: gap.name,
        proposition: gap.goal,
        firstLine: gap.start + 1,
        lastLine: gap.stop,
      }),
    )
  const text = feedback.join('\n') + '\n'
  const whole = fresh(
    text +
      'Return tactics proving the FULL original theorem. You may change any tactics or reuse the argument with a local correction.',
  )
  if (!gap) return { kind: 'whole', reason: mapped ? 'unconfined' : 'no_positions', whole }
  const targeted = fresh(
    text +
      'Return ONLY tactics for that local proposition. Omit the have, leading by and surrounding tactics. The original theorem must check after insertion.',
  )
  return {
    kind: 'targeted',
    reason: 'confined',
    whole,
    targeted,
    edit: { task: t, proof, log: v.log, source: v.source, phase: 14, ms: 0, gap },
  }
}

// Bind the text to its assembler. A fallback always consumes the one full
// repair slot. A rejected fragment never causes a second purchase.
export function repairJob(p: Repair, policy: Policy = 'whole') {
  if (policy === 'hybrid' && p.kind === 'targeted')
    return {
      slot: p.targeted,
      edit: p.edit,
      assemble: (fragment: string) => insert(p.edit, fragment),
    }
  return { slot: p.whole, edit: undefined, assemble: undefined }
}
