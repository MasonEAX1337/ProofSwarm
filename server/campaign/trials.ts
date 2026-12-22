import { shape, probe, adaptiveProbe } from './structure.ts'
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
export const branchPattern = (powers: number[]) =>
  ['1,3,1,1', '3,1,1,1', '4,1,1'].includes(powers.join(','))
const query = z.union([request, counterexample, shape])
export const trialLimits = z.strictObject({
  policy: z.literal('adaptive-v1').optional(),
  scope: z.literal('branches').optional(),
  requests: z.int().min(1).max(8),
  work: z.int().min(1).max(maxWork),
  opening: z.strictObject({ target: z.string().regex(/^[0-9a-f]{64}$/), request }).optional(),
})
export type TrialLimits = z.infer<typeof trialLimits>
// Keep the interpreter's literal, node, depth, primality and search bounds.
// Emit the same base-10000 arithmetic that a writer could supply explicitly.
function normalize(e: unknown, depth = 0): unknown {
  if (depth >= 32) throw Error('Counterexample expression too deep')
  if (Array.isArray(e)) return e.map((x) => normalize(x, depth + 1))
  if (typeof e !== 'number') return e
  if (!Number.isSafeInteger(e) || e < 0) throw Error('Expected a nonnegative safe integer')
  if (e <= 100000) return e
  return ['add', ['mul', normalize(Math.floor(e / 10000), depth + 2), 10000], e % 10000]
}
function parse(raw: unknown, adaptive = false) {
  const q = query.parse(raw)
  if (q.kind === 'counterexample') {
    const branch = { line: 1, vars: q.vars, goal: q.goal, premises: q.premises } as Branch
    if (adaptive) {
      branch.premises = q.premises.map((p) => normalize(p)) as Branch['premises']
      branch.goal = normalize(q.goal) as Branch['goal']
    }
    validateBranch(branch)
    return { kind: q.kind, steps: q.steps, branch }
  }
  return q
}
// Original parser for replaying sealed journals. New callers use TrialBudget.read.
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
type Submission =
  { request: z.infer<typeof query>; issue?: never } | { issue: string; request?: never }
function admission(text: string): Submission | null {
  if (!text.startsWith('experiment ')) return null
  const line = text.split('\n', 1)[0]
  if (line.length > 1200) return { issue: 'Request line exceeds 1200 characters.' }
  let raw: unknown
  // Reject rounded JSON decimals before they can become integer evidence.
  let inexact = false
  try {
    raw = JSON.parse(line.slice(11), (_key: string, value: unknown, ctx?: { source?: string }) => {
      if (
        typeof value === 'number' &&
        (!Number.isSafeInteger(value) || ctx?.source !== String(value))
      )
        inexact = true
      return value
    })
  } catch {
    return { issue: 'Expected one JSON object after experiment.' }
  }
  if (inexact) return { issue: 'Use plain safe integer literals without exponents or fractions.' }
  const valid = query.safeParse(raw)
  if (!valid.success)
    return {
      issue: 'Invalid experiment type, fields or bounds. Check the request format and limits.',
    }
  try {
    parse(valid.data, true)
    return { request: valid.data }
  } catch {
    return {
      issue:
        'Invalid counterexample. Use nonnegative safe integer literals, declared variables and typed operators. The expanded tree must have at most 320 nodes and depth below 32.',
    }
  }
}
export class TrialBudget {
  readonly limits: TrialLimits
  work = 0
  count = 0
  constructor(limits: TrialLimits) {
    this.limits = trialLimits.parse(limits)
  }
  read(text: string): Submission | null {
    if (this.limits.policy) return admission(text)
    const request = propose(text)
    return request ? { request } : null
  }
  submit(input: Submission) {
    if (input.request) return this.run(input.request)
    const issue = input.issue
    if (this.count >= this.limits.requests || this.work >= this.limits.work)
      return { status: 'unavailable', steps: 0 }
    this.count++
    return { status: 'unsupported', steps: 0, diagnostic: issue }
  }
  run(raw: unknown) {
    const adaptive = !!this.limits.policy
    const q = parse(raw, adaptive)
    const remaining = this.limits.work - this.work
    if (this.count >= this.limits.requests || remaining <= 0)
      return { status: 'unavailable', steps: 0 }
    this.count++
    if (
      this.limits.scope === 'branches' &&
      q.kind !== 'counterexample' &&
      (q.kind !== 'shape' || q.three[0] < 2 || q.three[1] > 21 || !branchPattern(q.powers))
    ) {
      return {
        status: 'unsupported',
        steps: 0,
        diagnostic:
          'Request outside the branch scope. Use powers [1,3,1,1], [3,1,1,1] or [4,1,1] with three inside [2,21], or a bounded counterexample.',
      }
    }
    if (q.kind === 'counterexample') {
      const allowance = Math.min(q.steps, remaining)
      const r = findWitness(q.branch, allowance)
      // The existing bounded solver also returns budget for an expression
      // outside its arithmetic range. Charge the grant in that case.
      if (r.status === 'budget' && r.nodes < allowance) {
        this.work += allowance
        return {
          status: 'unsupported',
          steps: allowance,
          ...(adaptive
            ? {
                diagnostic:
                  'Counterexample arithmetic limit. Primality tests are limited to 100000.',
              }
            : {}),
        }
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
    const r =
      q.kind === 'shape'
        ? (adaptive ? adaptiveProbe : probe)(q, remaining)
        : experiment(q, remaining)
    this.work += r.steps
    return r
  }
}

export function trialGuide(b: TrialBudget, field: 'brief' | 'finding') {
  return (
    (b.limits.policy
      ? 'Use only nonnegative safe integer constants. Large literals expand within the 320-node and depth limits. Primality arguments must be at most 100000. Unsupported requests consume a slot and provide no evidence. Shape searches compare eligible terminal strategies within the step allowance. '
      : '') +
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

export function writerRequest(
  text: string,
  preserve = false,
  adaptive = false,
  findingLimit = 1200,
) {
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
  if (adaptive) {
    if (!data.finding.startsWith('experiment ') || data.finding.length > findingLimit) return null
    return { proof: '', facts: [], finding: data.finding as string }
  }
  const q = propose(data.finding)
  if (!q) return null
  const line = 'experiment ' + JSON.stringify(q)
  const note = preserve ? data.finding.split('\n').slice(1).join('\n').trim() : ''
  const finding = note ? line + '\n' + note : line
  return finding.length <= 1200 ? { proof: '', facts: [], finding } : null
}
