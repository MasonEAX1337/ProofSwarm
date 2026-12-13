// Pure campaign decisions. Store the sealed plan before running and append the outcome after
// adjudication. Compare a stored tip externally when loading a chain to detect truncation.
import { z } from 'zod'
import { sha } from '../../verifier/official/pins.ts'
import { limits } from './policy.ts'
import { portfolioGate, reportForecasts, type ForecastRow, type PortfolioBlock } from './models.ts'

const text = z.string().min(1)
const stamp = z.int().nonnegative()
const hash = (x: unknown) => sha(JSON.stringify(x))
const scopeSchema = z
  .object({
    pins: text,
    model: text,
    effort: text,
    hardware: text,
    failureProfile: text,
  })
  .strict()
export type Scope = z.infer<typeof scopeSchema>
const snapshot = z
  .object({ campaign: text, artifact: text, scope: scopeSchema, digest: text })
  .strict()
type Snapshot = z.infer<typeof snapshot>

export function freezeCampaign(campaign: string, artifact: string, scope: Scope) {
  const frozen = {
    campaign: text.parse(campaign),
    artifact: text.parse(artifact),
    scope: Object.freeze(scopeSchema.parse(scope)),
  }
  return Object.freeze({ ...frozen, digest: hash(frozen) })
}

export function checkDrift(frozen: Snapshot, observed: Scope, integrity = true) {
  const { campaign, artifact, scope, digest } = snapshot.parse(frozen)
  const current = scopeSchema.parse(observed)
  const reasons: string[] = (Object.keys(scope) as (keyof Scope)[]).filter(
    (k) => scope[k] !== current[k],
  )
  if (!integrity || freezeCampaign(campaign, artifact, scope).digest !== digest)
    reasons.push('integrity')
  const enabled = reasons.length === 0
  return {
    enabled,
    reasons,
    artifact: enabled ? artifact : null,
    previous: artifact,
    action: enabled ? 'retain' : 'rollback',
  }
}

const families = z.array(text).min(1)
const design = z
  .object({
    revision: text,
    frozen: snapshot,
    hypothesis: text,
    challenger: text,
    alternatives: z.array(text).min(1),
    expectedGain: z.number(),
    evidenceNeeded: text,
    rollback: text,
    caps: limits,
    checkpoint: stamp,
    plannedBlocks: z.int().positive(),
    trainedThrough: stamp,
    evaluationStarts: stamp,
    trainingFamilies: families,
    holdoutFamilies: families,
  })
  .strict()
const status = z.enum(['passed', 'failed', 'inconclusive', 'untested'])
const outcome = z
  .object({
    at: stamp,
    observed: scopeSchema,
    integrity: z.boolean(),
    adjudicated: z
      .boolean()
      .refine((value) => Boolean(value), 'Only adjudicated observations may be appended'),
    actual: z.object({ calls: stamp, seconds: z.number().nonnegative(), tokens: stamp }).strict(),
    evidence: text,
    nextTest: text,
    gates: z.object({ G0: status, G1: status, G2: status, G3: status }).strict(),
    blocks: z.array(
      z
        .object({
          id: text,
          offered: z.int().positive(),
          writer: stamp,
          costOnly: stamp,
          candidate: stamp,
          capViolation: z.boolean(),
          unknownUsage: z.boolean(),
          cohortBreach: z.boolean(),
        })
        .strict(),
    ),
  })
  .strict()
export type ReviewPlan = z.infer<typeof design>
export type ReviewResult = z.infer<typeof outcome>
type Sealed = { previous: string; plan: ReviewPlan; digest: string }
type Decision = 'rollback' | 'checkpoint' | 'fallback' | 'replace' | 'advance'
export type ReviewRecord = Sealed & {
  seal: string
  result: ReviewResult
  decision: Decision
  nextArtifact: string | null
  G4: ReturnType<typeof portfolioGate>
  reasons: string[]
}

function same(p: ReviewPlan, q: ReviewPlan) {
  return p.hypothesis === q.hypothesis && hash(p.frozen.scope) === hash(q.frozen.scope)
}
function seal(history: ReviewRecord[], input: ReviewPlan): Sealed {
  const plan = design.parse(input)
  if (!checkDrift(plan.frozen, plan.frozen.scope).enabled) throw Error('Invalid frozen campaign')
  if (plan.frozen.artifact === plan.challenger)
    throw Error('Challenger must be a separate artifact')
  if (history.some((r) => r.plan.frozen.campaign === plan.frozen.campaign))
    throw Error('Use a fresh campaign')
  const used = new Set(
    history.flatMap((r) => [...r.plan.trainingFamilies, ...r.plan.holdoutFamilies]),
  )
  const training = new Set(plan.trainingFamilies)
  if (
    new Set(plan.holdoutFamilies).size !== plan.holdoutFamilies.length ||
    plan.holdoutFamilies.some((f) => training.has(f) || used.has(f))
  )
    throw Error('A fresh holdout family is required')
  if (
    plan.trainedThrough >= plan.evaluationStarts ||
    plan.checkpoint <= plan.evaluationStarts ||
    plan.evaluationStarts <= (history.at(-1)?.result.at ?? -1)
  )
    throw Error('Invalid time split or checkpoint')
  if (history.some((r) => same(r.plan, plan) && r.decision === 'replace'))
    throw Error('Retired hypothesis. Test a different mechanism.')
  const previous = history.at(-1)?.digest ?? ''
  return { previous, plan, digest: hash({ previous, plan }) }
}

function conclude(history: ReviewRecord[], sealed: Sealed, data: ReviewResult): ReviewRecord {
  const result = outcome.parse(data)
  const { plan, previous } = sealed
  if (result.at < plan.evaluationStarts) throw Error('Outcome predates evaluation')
  const used = new Set(history.flatMap((r) => r.result.blocks.map((b) => b.id)))
  if (result.blocks.some((b) => used.has(b.id)) || result.blocks.length > plan.plannedBlocks)
    throw Error('Use only fresh campaign blocks within the sealed plan')
  const drift = checkDrift(plan.frozen, result.observed, result.integrity)
  const G4 = portfolioGate(result.blocks, plan.plannedBlocks)
  const reasons = [...drift.reasons]
  if (
    result.actual.calls > plan.caps.calls ||
    result.actual.seconds > plan.caps.seconds ||
    result.actual.tokens > plan.caps.tokens ||
    result.blocks.some((b) => b.capViolation || b.unknownUsage)
  )
    reasons.push('accounting')
  if (result.gates.G0 !== 'passed') reasons.push('integrity_gate')
  let decision: Decision
  if (reasons.length) decision = 'rollback'
  else if (result.at > plan.checkpoint) {
    decision = 'checkpoint'
    reasons.push('expired')
  } else if (
    Object.values(result.gates).includes('failed') ||
    result.blocks.some((b) => b.cohortBreach) ||
    (G4.gate === 'failed' &&
      ((G4.writer.interval95?.[1] ?? 1) < 0.05 || (G4.costOnly.interval95?.[1] ?? 1) <= 0))
  ) {
    decision = 'replace'
    reasons.push('failed_gate')
  } else if (Object.values(result.gates).every((g) => g === 'passed') && G4.gate === 'passed') {
    decision = 'advance'
  } else if (history.some((r) => same(r.plan, plan) && r.decision === 'fallback')) {
    decision = 'replace'
    reasons.push('second_inconclusive')
  } else {
    decision = 'fallback'
    reasons.push('inconclusive')
  }
  const nextArtifact =
    decision === 'rollback' ? null : decision === 'advance' ? plan.challenger : plan.frozen.artifact
  const entry = { previous, plan, seal: sealed.digest, result, decision, nextArtifact, G4, reasons }
  return { ...entry, digest: hash(entry) }
}

export function verifyReviews(history: ReviewRecord[]) {
  const prior: ReviewRecord[] = []
  for (const record of history) {
    if (record.previous !== (prior.at(-1)?.digest ?? '')) throw Error('Broken review chain')
    const expected = conclude(prior, seal(prior, record.plan), record.result)
    if (hash(record) !== hash(expected)) throw Error('Review digest mismatch')
    prior.push(record)
  }
  return prior.at(-1)?.digest ?? ''
}
export function sealReview(history: ReviewRecord[], plan: ReviewPlan) {
  verifyReviews(history)
  return seal(history, plan)
}
export function finishReview(history: ReviewRecord[], sealed: Sealed, data: ReviewResult) {
  if (hash(sealed) !== hash(sealReview(history, sealed.plan))) throw Error('Plan digest mismatch')
  return conclude(history, sealed, data)
}

// Offline only. Family assignment and observation times come from the sealed manifest and audited
// journal. This refits the challenger from development data without replacing the active artifact.
export function refitChallenger(sealed: Sealed, observations: { at: number; row: ForecastRow }[]) {
  const { plan, previous } = sealed
  if (hash({ previous, plan }) !== sealed.digest) throw Error('Plan digest mismatch')
  const rows = observations.map(({ at, row }) => {
    stamp.parse(at)
    const dev = row.split === 'development'
    if (!(dev ? plan.trainingFamilies : plan.holdoutFamilies).includes(row.family))
      throw Error('Family outside frozen split')
    if (dev ? at > plan.trainedThrough : at < plan.evaluationStarts || at > plan.checkpoint)
      throw Error('Observation outside frozen time window')
    return row
  })
  return { artifact: plan.challenger, manifest: sealed.digest, report: reportForecasts(rows) }
}

export function reviewDemo() {
  const history: ReviewRecord[] = []
  const scope = {
    pins: 'fixture',
    model: 'writer',
    effort: 'medium',
    hardware: 'simulated',
    failureProfile: 'stable',
  }
  for (const [i, hypothesis] of ['rank', 'cost', 'routing', 'routing', 'direct'].entries()) {
    const start = 100 * i
    const plan = sealReview(history, {
      revision: 'fixture',
      frozen: freezeCampaign('campaign-' + i, 'baseline', scope),
      hypothesis,
      challenger: 'proposal-' + i,
      alternatives: ['capped writer', 'cost only'],
      expectedGain: 0.05,
      evidenceNeeded: 'matched independent campaigns',
      rollback: 'keep the baseline',
      caps: { calls: 2000, seconds: 1000, tokens: 100000 },
      checkpoint: start + 50,
      trainedThrough: start,
      evaluationStarts: start + 1,
      trainingFamilies: ['training'],
      holdoutFamilies: Array.from({ length: 10 }, (_, j) => 'fresh-' + i + '-' + j),
      plannedBlocks: 10,
    })
    const blocks: PortfolioBlock[] = Array.from(
      { length: i === 2 || i === 3 ? 1 : 10 },
      (_, j) => ({
        id: 'block-' + i + '-' + j,
        offered: 20,
        candidate: i === 0 ? 1 + (j % 2) : 6 + (j % 2),
        writer: 3,
        costOnly: 4,
        capViolation: false,
        unknownUsage: false,
        cohortBreach: false,
      }),
    )
    history.push(
      finishReview(history, plan, {
        at: start + (i === 1 ? 51 : 45),
        observed: scope,
        integrity: true,
        adjudicated: true,
        actual: { calls: 0, seconds: 0, tokens: 0 },
        evidence: 'synthetic outcomes',
        nextTest: 'test a fresh mechanism offline',
        gates: { G0: 'passed', G1: 'passed', G2: 'passed', G3: 'passed' },
        blocks,
      }),
    )
  }
  return { synthetic: true, history, tip: verifyReviews(history) }
}
