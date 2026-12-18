import { moduleContext } from './official.ts'
import { certificate, replay, witnessMenu } from './witness.ts'
import { z } from 'zod'
import { finiteStep, strategy, type Attempt, type Run } from '../shared.ts'
import { visible } from './search.ts'

export class InvalidProof extends Error {}

// Fixed codes are safe to count. Do not retain rejected text or parser errors.
export const submissionIssue = z.enum([
  'json',
  'schema',
  'note_limit',
  'empty',
  'character_limit',
  'line_limit',
  'placeholder',
  'command',
  'comment',
  'control',
  'symbol',
  'leading_by',
  'no_op',
])
export type SubmissionIssue = z.infer<typeof submissionIssue>
class SubmissionError extends InvalidProof {
  reason: SubmissionIssue
  constructor(reason: SubmissionIssue, message: string) {
    super(message)
    this.reason = reason
  }
}

export const proofSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['proof', 'note'],
  properties: { proof: { type: 'string' }, note: { type: 'string' } },
}

// Keep the original envelope for replay and the historical control.
// The team writer already required a non-whitespace character at generation.
export const attemptSchema = {
  ...proofSchema,
  properties: { ...proofSchema.properties, proof: { type: 'string', pattern: '\\S' } },
}

// The only editable region is a tactic block. This filter keeps common command,
// placeholder and metaprogramming constructs out. Docker is the isolation boundary.
const prohibited =
  /\b(?:sorry\w*|admit|axioms?|constant|opaque|theorem|lemma|import|prelude|def|example|structure|class|instance|inductive|namespace|section|end|variable|universe|set_option|unsafe|partial|macro\w*|elab\w*|syntax|notation|attribute|initialize|builtin_initialize|native_decide|reduceBool|reduceNat|ofReduceBool|ofReduceNat|trustCompiler|run_\w+|IO|Lean|Meta|System|implemented_by|extern|eval\w*|export|include|omit|local|open|register_\w*|debug|trace\w*|dbg\w*|logInfo|exact\?|apply\?|do)\b/i
// These fully qualified Mathlib names collide with the eval/trace prefix
// filter. Ignore only whole, case-sensitive references during that one check.
// Never rewrite submitted source or allow bare eval, trace or tactic names.
const mathNames =
  /(?<![\p{L}\p{N}\p{M}\p{Pc}'.!?])(?:Polynomial\.eval(?:_add|_mul|_pow|_C|_X)?|MvPolynomial\.eval|Matrix\.trace)(?![\p{L}\p{N}\p{M}\p{Pc}'.!?])/gu
// A sustained research turn may need many local lemmas. Leave every existing
// submission size unchanged and share the same tactic and command restrictions.
export function proofBody(raw: string, mode?: 'research') {
  const [lines, chars] = mode === 'research' ? [500, 32000] : [100, 6000]
  const body = raw.replaceAll('\r\n', '\n').trim()
  const size =
    'Return a nonempty tactic body of at most ' + lines + ' lines and ' + chars + ' characters.'
  if (!body) throw new SubmissionError('empty', size)
  if (body.length > chars) throw new SubmissionError('character_limit', size)
  if (body.split('\n').length > lines) throw new SubmissionError('line_limit', size)
  const plain =
    'Only plain Lean tactics are accepted. Remove commands, placeholders, meta code, comments, strings and tabs.'
  if (/\b(?:sorry\w*|admit)\b/i.test(body)) throw new SubmissionError('placeholder', plain)
  if (prohibited.test(body.replace(mathNames, 'psMath')) || /\b(?:exact|apply)\?/i.test(body))
    throw new SubmissionError('command', plain)
  if (/--|\/-|-\//.test(body)) throw new SubmissionError('comment', plain)
  if (/[\p{Cf}\p{Zl}\p{Zp}]|[\x00-\x09\x0b-\x1f\x7f-\x9f]/u.test(body))
    throw new SubmissionError('control', plain)
  if (/[#@"`\\«»]/.test(body)) throw new SubmissionError('symbol', plain)
  if (/^by\b/.test(body))
    throw new SubmissionError('leading_by', 'Omit the leading by and return just its tactics.')
  return body
}
const envelope = z.object({ proof: z.string(), note: z.string() }).strict()
export function decodeProof(text: string, mode?: 'research') {
  const parsed = envelope.safeParse(JSON.parse(text))
  if (!parsed.success) throw new SubmissionError('schema', 'Expected proof and note strings.')
  if (parsed.data.note.length > 1000)
    throw new SubmissionError('note_limit', 'Return a note of at most 1000 characters.')
  return { tactic: proofBody(parsed.data.proof, mode), notes: parsed.data.note }
}
export function classifySubmission(text: string, excludeNoOp = false, mode?: 'research') {
  try {
    const value = decodeProof(text, mode)
    // Keep skip available for explicit deletion controls. Never turn a blank
    // or a do-nothing submission into a repair opportunity in a new study.
    if (excludeNoOp && /^(?:(?:all_goals\s+)?(?:skip|done)(?:[\s;]+|$))+$/.test(value.tactic))
      return { ok: false as const, reason: 'no_op' as const }
    return { ok: true as const, ...value }
  } catch (error) {
    if (error instanceof SubmissionError) return { ok: false as const, reason: error.reason }
    if (error instanceof SyntaxError) return { ok: false as const, reason: 'json' as const }
    throw error
  }
}
// Extra feedback for the campaign writer. A rejected tactic stays rejected.
// Return a fixed category only. In particular, never log arbitrary eval/trace names.
export type Restriction =
  'scope' | 'option' | 'declaration' | 'native' | 'suggestion' | 'restricted'
function prohibitedWord(proof: string) {
  return prohibited.exec(proof.replace(mathNames, 'psMath'))?.[0].toLowerCase()
}
// Narrow an already rejected catch-all result to fixed labels. A trigger
// describes a lexical match, never a judgment about the writer's intent.
export function restrictedTrigger(proof: string) {
  const word = prohibitedWord(proof)
  switch (word) {
    case 'lean':
    case 'end':
    case 'partial':
    case 'local':
    case 'do':
      return word
    default:
      return /^(?:trace|eval|dbg|debug|loginfo)/.test(word ?? '') ? 'diagnostic' : 'other'
  }
}
export type RestrictedTrigger = ReturnType<typeof restrictedTrigger>

export function researchSubmission(text: string) {
  const parsed = classifySubmission(text, true, 'research')
  if (parsed.ok || parsed.reason !== 'command') return parsed
  // A command rejection has already passed the JSON and envelope checks.
  const proof: string = JSON.parse(text).proof
  const match = prohibitedWord(proof)
  let restriction: Restriction = 'restricted'
  if (match === 'open' || match === 'namespace' || match === 'section') restriction = 'scope'
  else if (match === 'set_option') restriction = 'option'
  else if (match === 'native_decide') restriction = 'native'
  else if (match === 'lemma' || match === 'theorem' || match === 'def' || match === 'example')
    restriction = 'declaration'
  else if (!match || match === 'exact?' || match === 'apply?') restriction = 'suggestion'
  return { ...parsed, restriction }
}
export function repairParent(r: Run, a: Attempt) {
  const failed = visible(r, a.branch).filter((m) => m.stage === a.stage && m.state === 'pruned')
  return failed.findLast((m) => m.branch === a.branch) ?? failed.at(-1)
}
export function proofPacket(r: Run, a: Attempt) {
  const prior = repairParent(r, a)
  const history = visible(r, a.branch)
  return {
    attempt: a.index,
    lean: r.target.official ? '4.33.1' : '4.19.0',
    imports: [r.target.official?.module ?? 'Std'],
    statement: r.target.official ? r.target.goal : undefined,
    context: r.target.official ? r.target.scope : undefined,
    strategy: strategy(r, a.branch),
    definitions: r.target.official ? moduleContext(r.target.id) : r.target.definitions,
    theorem: r.target.official
      ? 'OMA.solution : ' + r.target.official.target
      : a.stage === 'lemma'
        ? 'helper ' + r.target.lemma
        : 'candidate ' + r.target.goal,
    helper: a.sharedFrom != null ? r.target.lemma : undefined,
    previous: prior && { attempt: prior.index, proof: prior.tactic, diagnostic: prior.log },
    otherAttempts: history
      .filter((m) => m.stage === a.stage && m !== prior)
      .slice(-5)
      .map((m) => ({
        proof: m.tactic?.slice(0, 1200),
        result: m.state,
        diagnostic: m.log?.slice(0, 600),
      })),
  }
}
export function generatedSource(r: Run, a: Attempt) {
  const indent = (s: string) =>
    proofBody(s)
      .split('\n')
      .map((line) => '  ' + line)
      .join('\n')
  const packet = proofPacket(r, a)
  if (r.target.official) {
    return (
      'import ' +
      r.target.official.module +
      '\n\nset_option maxHeartbeats 4000000 in\ntheorem ' +
      packet.theorem +
      ' := by\n' +
      indent(a.tactic!) +
      '\n'
    )
  }
  const helper =
    a.sharedFrom == null
      ? undefined
      : visible(r, a.branch).find(
          (m) => m.branch === a.sharedFrom && m.stage === 'lemma' && m.state === 'verified',
        )
  if (a.sharedFrom != null && !helper) throw Error('Missing verified helper')
  return [
    'import Std',
    'set_option autoImplicit false',
    'set_option maxHeartbeats 1000000',
    r.target.definitions,
    helper && 'theorem helper ' + r.target.lemma + ' := by\n' + indent(helper.tactic!),
    'theorem ' + packet.theorem + ' := by\n' + indent(a.tactic!),
    '#print axioms ' + (a.stage === 'lemma' ? 'helper' : 'candidate'),
    '',
  ]
    .filter((v) => v != null)
    .join('\n')
}

// A deterministic baseline synthesizes a script from Lean's own simp? suggestions.
// Each revision spends a new attempt. Suggested text goes through the same guard.
export function repair(r: Run, a: Attempt, reserved: Set<string>) {
  const prior = repairParent(r, a)
  const used = visible(r, a.branch)
    .filter((m) => m.stage === a.stage)
    .map((m) => m.tactic)
  if (r.problem === replay.id || r.problem === finiteStep) {
    for (const choice of witnessMenu) {
      const tactic = certificate(choice, !!r.target.official).replaceAll('\n  ', '\n')
      if (used.includes(tactic) || reserved.has(tactic)) continue
      if (r.policy === 'adaptive') reserved.add(tactic)
      return { tactic, notes: choice }
    }
    throw new InvalidProof('No remaining certificate candidates.')
  }
  const suggestion = prior?.log?.match(/^Try this: (simp only \[[^\n]+\])$/m)?.[1]
  const prefix =
    suggestion ?? (prior?.tactic?.startsWith('simp') ? prior.tactic.split(' <;> ')[0] : undefined)
  const goal = a.stage === 'lemma' ? r.target.lemma! : r.target.goal
  const induction = r.target.definitions?.match(/^def (twice|tri) /m)?.[1]
  const candidates = [
    ...(a.sharedFrom != null
      ? [
          'simp [helper] <;> omega',
          'simp [helper, Nat.add_mul, Nat.mul_add] <;> omega',
          'rw [helper] <;> simp [Nat.add_mul, Nat.mul_add] <;> ac_rfl',
        ]
      : []),
    ...(prefix && prior?.log?.includes('⊢') ? [prefix + ' <;> omega', prefix + ' <;> ac_rfl'] : []),
    ...(prior?.log?.includes('made no progress') ? ['omega'] : []),
    ...(induction
      ? ['induction n <;> simp_all [' + induction + ', Nat.mul_add, Nat.add_mul] <;> omega']
      : []),
    ...(goal.includes('Fin ') ? ['decide'] : []),
    ...['simp? [Nat.mul_add, Nat.add_mul]', 'omega', 'grind', 'simp', 'rfl'].slice(a.branch),
    'simp_all',
    'omega',
    'grind',
    'decide +revert',
  ]
  const tactic = candidates.find((t) => !used.includes(t) && !reserved.has(a.stage + t))
  if (!tactic) throw new InvalidProof('Local repair strategies exhausted.')
  if (r.policy === 'adaptive') reserved.add(a.stage + tactic)
  return {
    tactic,
    notes:
      suggestion && tactic.startsWith(suggestion)
        ? 'Used Lean’s suggested rewrite and added a tactic for the remaining goals.'
        : prior
          ? 'Revised the tactic after checking Lean’s diagnostic.'
          : 'Initial local proof proposal.',
  }
}
