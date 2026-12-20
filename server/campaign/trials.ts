import { shape, probe } from './structure.ts'
import { z } from 'zod'
import { experiment, request, maxWork } from './experiments.ts'
import { findWitness, instance, validateBranch, type Branch } from './counterexample-search.ts'

// A deliberately small interface. Only data parsed from the first line of
// the designated response field can trigger work, never a proof or log.
const counterexample = z.strictObject({
  kind: z.literal('counterexample'),
  steps: z.int().min(1).max(10000),
  vars: z.array(z.string().max(32)).max(6),
  premises: z.array(z.unknown()).max(40),
  goal: z.unknown(),
})
const query = z.union([request, counterexample, shape])
export const trialLimits = z.strictObject({
  requests: z.int().min(1).max(8),
  work: z.int().min(1).max(maxWork),
  opening: z.strictObject({ target: z.string().regex(/^[0-9a-f]{64}$/), request }).optional(),
})
export type TrialLimits = z.infer<typeof trialLimits>
function parse(raw: unknown) {
  const q = query.parse(raw)
  if (q.kind === 'counterexample') {
    const branch = { line: 1, vars: q.vars, goal: q.goal, premises: q.premises } as Branch
    validateBranch(branch)
    return { kind: q.kind, steps: q.steps, branch }
  }
  return q
}
export function propose(text: string) {
  if (!text.startsWith('experiment ')) return null
  const line = text.split('\n', 1)[0]
  if (line.length > 1200) return null
  try {
    const raw = JSON.parse(line.slice(11))
    parse(raw)
    return query.parse(raw)
  } catch {
    return null
  }
}
export class TrialBudget {
  readonly limits: TrialLimits
  work = 0
  count = 0
  constructor(limits: TrialLimits) {
    this.limits = trialLimits.parse(limits)
  }
  run(raw: unknown) {
    const q = parse(raw)
    const remaining = this.limits.work - this.work
    if (this.count >= this.limits.requests || remaining <= 0)
      return { status: 'unavailable', steps: 0 }
    this.count++
    if (q.kind === 'counterexample') {
      const allowance = Math.min(q.steps, remaining)
      const r = findWitness(q.branch, allowance)
      // The existing bounded solver also returns budget for an expression
      // outside its arithmetic range. Charge the grant in that case.
      if (r.status === 'budget' && r.nodes < allowance) {
        this.work += allowance
        return { status: 'unsupported', steps: allowance }
      }
      this.work += r.nodes
      const claim =
        r.status === 'found' ? instance({ branch: q.branch, values: r.values }) : undefined
      return {
        status: r.status,
        steps: r.nodes,
        ...(r.status === 'found' ? { values: r.values, claim } : {}),
      }
    }
    const r = q.kind === 'shape' ? probe(q, remaining) : experiment(q, remaining)
    this.work += r.steps
    return r
  }
}

export function trialGuide(b: TrialBudget, field: 'brief' | 'finding') {
  return (
    'You cannot invoke tools directly. The controller can run a bounded numerical experiment from your response. The first line of ' +
    field +
    ' may be the word experiment, a space, then one JSON object. ' +
    (field === 'brief'
      ? 'The assigned writer receives the result before writing. Add the actual assignment on the following line.'
      : 'To request a test instead of guessing a proof, use empty proof and facts. The next director sees the result. This still costs a call.') +
    ' Requests: {"kind":"check","n":"123"} tests the two-hyperperfect identity and proposed family for a decimal n from 1 to 10^12. {"kind":"search","limit":"100000","steps":10000} searches a range through a positive limit at most 10^18. {"kind":"counterexample","vars":["a"],"premises":[["lt",0,"a"]],"goal":["lt","a",2],"steps":100} searches naturals 0..64 for premises true and goal false. Operators max add sub mul div mod eq ne lt le and or not prime. Counterexample steps at most 10000. Use no code. Results are advisory, never Lean evidence. A budget or unavailable result settles nothing. A negative search is limited to its stated range. Remaining requests ' +
    (b.limits.requests - b.count) +
    ', work ' +
    (b.limits.work - b.work) +
    '.\n'
  )
}

export function writerRequest(text: string, preserve = false) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (
    !data ||
    data.proof !== '' ||
    !Array.isArray(data.facts) ||
    data.facts.length ||
    typeof data.finding !== 'string' ||
    Object.keys(data).length !== 3
  )
    return null
  const q = propose(data.finding)
  if (!q) return null
  const line = 'experiment ' + JSON.stringify(q)
  const note = preserve ? data.finding.split('\n').slice(1).join('\n').trim() : ''
  const finding = note ? line + '\n' + note : line
  return finding.length <= 1200 ? { proof: '', facts: [], finding } : null
}
