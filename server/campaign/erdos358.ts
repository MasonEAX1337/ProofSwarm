// Prospective one-family study. No inherited grant or automatic retries.
import assert from 'node:assert/strict'
import {
  researchSubmission,
  restrictedTrigger,
  type RestrictedTrigger,
  type SubmissionIssue,
  type Restriction,
} from '../proofs.ts'

export const erdos = {
  key: 'erdos358-01',
  id: 'Erdos358.f_id',
  goal: 'Erdos358.f id = fun n : ℕ => (n.divisors.filter (fun d => Odd d)).card',
  module: 'FormalConjectures.ErdosProblems.«358»',
  total: { calls: 36, tokens: 1170000, seconds: 21600 },
} as const

export function workerBudget(elapsed: number) {
  assert(
    Number.isSafeInteger(elapsed) && elapsed >= 0 && elapsed < 360000,
    'Verifier deadline exceeded',
  )
  return 360000 - elapsed
}

// A check can take six minutes including the diagnostic probe. Allow twenty
// extra seconds per process and two minutes of scheduling and shutdown slack.
export function reserveSeconds(kind: 'direct' | 'helper' | 'planner', width: number) {
  assert(width === 1 || width === 2)
  const checks = kind === 'helper' ? 2 * width + 7 : kind === 'planner' ? 5 : 4 * width
  return Math.max(3000, 900 + 120 + checks * 380)
}

type Submission =
  | { ok: true; tactic: string; notes: string; normalized?: true }
  | {
      ok: false
      reason: SubmissionIssue
      restriction?: Restriction
      line?: number
      trigger?: RestrictedTrigger
    }
export function submission(text: string): Submission {
  const parsed = researchSubmission(text)
  if (parsed.ok) return parsed
  if (parsed.reason === 'command') {
    // No untrusted text goes back into feedback. The envelope has already been validated.
    const proof: string = JSON.parse(text).proof
    const lines = proof.split('\n')
    const line = lines.findIndex((proof) => {
      const x = researchSubmission(JSON.stringify({ proof, note: '' }))
      return (
        !x.ok &&
        x.reason === 'command' &&
        'restriction' in x &&
        'restriction' in parsed &&
        x.restriction === parsed.restriction
      )
    })
    return {
      ...parsed,
      ...(line < 0 ? {} : { line: line + 1 }),
      ...('restriction' in parsed && parsed.restriction === 'restricted'
        ? { trigger: restrictedTrigger(proof) }
        : {}),
    }
  }
  if (parsed.reason !== 'control' && parsed.reason !== 'leading_by') return parsed
  const raw = JSON.parse(text) as { proof: string; note: string }
  const lines = raw.proof
    .replaceAll('\r\n', '\n')
    .split('\n')
    .map((l) => l.replace(/^[ \t]+/, (indent) => indent.replaceAll('\t', '  ')))
  if (lines[0].trim() === 'by') {
    lines.shift()
    const n = lines[0]?.match(/^ +/)?.[0].length
    if (!n || lines.some((l) => l.trim() && !l.startsWith(' '.repeat(n)))) return parsed
    for (let i = 0; i < lines.length; i++) lines[i] = lines[i].slice(n)
  }
  const proof = lines.join('\n')
  if (proof === raw.proof) return parsed
  const clean = researchSubmission(JSON.stringify({ ...raw, proof }))
  return clean.ok ? { ...clean, normalized: true } : parsed
}

export const formatReminder = [
  'Use only Lean tactics. Before returning, check every line including nested proofs. Use classical and fully qualified names. Do not write open, open scoped, namespace, end, set_option, def, lemma, theorem, native_decide, exact?, apply?, do, eval or trace commands. Avoid identifiers named after these keywords. Use have for local results.',
  'A heartbeat or recursion limit needs a cheaper tactic or smaller local steps. Never follow suggestions to raise the limit.',
  'Use spaces for indentation and no comments. The proof string should start at column one with a tactic. For example, intro h followed by a newline and exact h. The server supplies the outer := by. Keep note empty unless asked to propose a split.',
].join(' ')

const hints: Partial<Record<RestrictedTrigger, string>> = {
  lean: 'The standalone word Lean is restricted. Return only tactic lines in the proof field. Omit any prose or metaprogramming.',
  do: 'The word do is restricted. Use ordinary tactic blocks and omit explanatory text.',
  end: 'Remove the restricted word end. Use indentation for nested proofs.',
  partial:
    'The word partial is restricted even as a local name. Use a different identifier and return tactics only.',
  local: 'The word local is restricted. Use a named have within the proof.',
  diagnostic:
    'Remove trace, eval, logInfo and debug calls or identifiers beginning with a restricted prefix.',
}
export function triggerHint(trigger: RestrictedTrigger) {
  return Object.hasOwn(hints, trigger) ? hints[trigger] : undefined
}
