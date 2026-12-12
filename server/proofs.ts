import { moduleContext } from './official.ts'
import { certificate, replay, witnessMenu } from './witness.ts'
import { z } from 'zod'
import { finiteStep, strategy, type Attempt, type Run } from '../shared.ts'
import { visible } from './search.ts'

export class InvalidProof extends Error {}

export const proofSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['proof', 'note'],
  properties: { proof: { type: 'string' }, note: { type: 'string' } },
}

// The only editable region is a tactic block. This filter keeps common command,
// placeholder and metaprogramming constructs out. Docker is the isolation boundary.
const prohibited =
  /\b(?:sorry\w*|admit|axioms?|constant|opaque|theorem|lemma|import|prelude|def|example|structure|class|instance|inductive|namespace|section|end|variable|universe|set_option|unsafe|partial|macro\w*|elab\w*|syntax|notation|attribute|initialize|builtin_initialize|native_decide|reduceBool|reduceNat|ofReduceBool|ofReduceNat|trustCompiler|run_\w+|IO|Lean|Meta|System|implemented_by|extern|eval\w*|export|include|omit|local|open|register_\w*|debug|trace\w*|dbg\w*|logInfo|exact\?|apply\?|do)\b/i
export function proofBody(raw: string) {
  const body = raw.replaceAll('\r\n', '\n').trim()
  if (!body || body.length > 6000 || body.split('\n').length > 100)
    throw new InvalidProof(
      'Return a nonempty tactic body of at most 100 lines and 6000 characters.',
    )
  if (
    prohibited.test(body) ||
    /[#@"`\\«»]|--|\/-|-\/|[\p{Cf}\p{Zl}\p{Zp}]|[\x00-\x09\x0b-\x1f\x7f-\x9f]/u.test(body)
  )
    throw new InvalidProof(
      'Only plain Lean tactics are accepted. Remove commands, placeholders, meta code, comments, strings and tabs.',
    )
  if (/^by\b/.test(body)) throw new InvalidProof('Omit the leading by and return just its tactics.')
  return body
}
export function decodeProof(text: string) {
  const parsed = z
    .object({ proof: z.string(), note: z.string().max(1000) })
    .strict()
    .safeParse(JSON.parse(text))
  if (!parsed.success) throw new InvalidProof('Expected proof and note strings.')
  return { tactic: proofBody(parsed.data.proof), notes: parsed.data.note }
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
