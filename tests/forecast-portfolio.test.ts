import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  compareQueues,
  explorationAllowance,
  rankQueue,
  type QueueItem,
} from '../server/forecast/portfolio.ts'
import {
  checkDrift,
  finishReview,
  freezeCampaign,
  refitChallenger,
  reviewDemo,
  sealReview,
  verifyReviews,
} from '../server/forecast/review.ts'

const reserve = { calls: 1, seconds: 10, tokens: 100 }
const remaining = { calls: 20, seconds: 200, tokens: 2000 }
const options = { seed: 'pilot', policy: 'candidate' as const, remaining }
function item(id: string, fields: Partial<QueueItem> = {}): QueueItem {
  return {
    id,
    priority: 1,
    cohort: 'open',
    reserve,
    cost: reserve,
    probability: 0.5,
    eligible: true,
    ...fields,
  }
}

test('T13 scores by the scarcest resource, uses seeded ties and preserves protected cohort slots', () => {
  const items = [
    item('warm', { priority: 10, cohort: 'known' }),
    item('slow', {
      probability: 0.75,
      cost: { ...reserve, seconds: 30 },
      reserve: { ...reserve, seconds: 30 },
    }),
    item('fast'),
  ]
  const ranked = rankQueue(items, { ...options, quotas: { open: 1 } })
  assert.deepEqual(
    ranked.map((r) => r.id),
    ['fast', 'slow', 'warm'],
  )
  assert.equal(ranked[0].score, 10)
  assert.equal(ranked[1].score, 5)
  assert.equal(ranked[2].eligible, false)
  assert.equal(rankQueue(items, options)[0].id, 'warm')
  assert.deepEqual(rankQueue([...items].reverse(), options), rankQueue(items, options))
  const ties = Array.from({ length: 10 }, (_, i) => item('tie' + i))
  assert.deepEqual(rankQueue(ties, options), rankQueue(ties.reverse(), options))
  assert.equal(
    rankQueue([item('warm', { cohort: 'known' })], { ...options, quotas: { open: 2 } })[0].eligible,
    false,
  )
})

test('A missing estimate preserves the seeded baseline and invalid resources cannot produce an infinite score', () => {
  const items = [item('a', { probability: null }), item('b'), item('c', { priority: 10 })]
  const candidate = rankQueue(items, options)
  const writer = rankQueue(items, { ...options, policy: 'writer' })
  assert.deepEqual(
    candidate.map((r) => r.id),
    writer.map((r) => r.id),
  )
  assert.ok(candidate.every((r) => r.reason === 'seeded_fallback' && r.score === null))
  assert.throws(() =>
    rankQueue([item('x', { cost: { calls: 0, seconds: 0, tokens: 0 } })], options),
  )
  assert.throws(() => rankQueue([item('x'), item('x')], options), /duplicate/i)
  assert.equal(
    rankQueue([item('x')], { ...options, remaining: { ...remaining, tokens: 1 } })[0].eligible,
    false,
  )
  assert.equal(
    rankQueue([item('x')], { ...options, remaining: { ...remaining, calls: 0 } })[0].eligible,
    false,
  )
})

test('T13 replay charges the chosen deferred audit to both budgets and records the rejected pool', () => {
  const items = [
    item('a', { deferred: true }),
    item('b', { probability: null }),
    item('c', { eligible: false, deferred: true }),
  ]
  const exploration = explorationAllowance({ ...remaining, calls: 19 })
  assert.deepEqual(exploration, { calls: 1, seconds: 20, tokens: 200 })
  const ranked = rankQueue(items, { ...options, exploration })
  assert.deepEqual(rankQueue(items.slice().reverse(), { ...options, exploration }), ranked)
  assert.ok(ranked[0].exploration)
  assert.equal(ranked[0].selectionProbability, 0.5)
  assert.equal(ranked.find((r) => r.id === 'c')!.selectionProbability, 0)
  const deferred = [item('a', { deferred: true }), item('b', { deferred: true })]
  const [next] = rankQueue(deferred, { ...options, exploration })
  const obs = [{ id: next.id, compatible: true, solved: false, spent: reserve }]
  const result = compareQueues(deferred, { ...options, exploration }, obs)
  const policy = result.candidate
  assert.deepEqual(policy.spent, reserve)
  assert.deepEqual(policy.explorationSpent, reserve)
  assert.equal(policy.trace.length, 1)
  assert.equal(policy.trace[0].selectionProbability, 0.5)
  assert.equal(policy.trace[0].rejected.length, 1)
  assert.equal(compareQueues(deferred, { ...options }).candidate.auditBlindSpot, true)
})

test('Changing the order or encountering a missing continuation produces no counterfactual successes', () => {
  const items = [
    item('x', {
      probability: 0.9,
      reserve: { ...reserve, seconds: 20 },
      cost: { ...reserve, seconds: 20 },
    }),
    item('y', { probability: 0.1 }),
  ]
  const obs = [{ id: 'x', compatible: true, solved: true, spent: reserve }]
  const report = compareQueues(items, options, obs)
  assert.equal(report.descriptive, true)
  assert.equal(report.candidate.verifiedPrefix, 1)
  assert.equal(report.candidate.verified, null)
  assert.equal(report.cost.verifiedPrefix, 0)
  assert.equal(report.cost.reason, 'order_changed')
  assert.equal(report.cost.verified, null)
  assert.equal(
    compareQueues(items, options, obs.concat([{ ...obs[0], id: 'y' }])).candidate.verified,
    2,
  )
  assert.equal(
    compareQueues(items, options, [{ ...obs[0], compatible: false }]).candidate.verifiedPrefix,
    0,
  )
  assert.equal(
    compareQueues(items, options, [{ ...obs[0], spent: { ...reserve, tokens: 9999 } }]).candidate
      .verifiedPrefix,
    0,
  )
})

test('T15 freezes a campaign version and rolls predictions back on integrity, pin, model or machine drift', () => {
  const scope = { pins: '1', model: 'm', effort: 'low', hardware: 'cpu', failureProfile: 'stable' }
  const frozen = freezeCampaign('work', 'v1', scope)
  assert.equal(checkDrift(frozen, scope).artifact, 'v1')
  assert.equal(checkDrift(frozen, scope, false).enabled, false)
  for (const k of Object.keys(scope)) {
    const status = checkDrift(frozen, { ...scope, [k]: 'changed' })
    assert.equal(status.enabled, false)
    assert.equal(status.artifact, null)
    assert.ok(status.reasons.includes(k))
  }
  scope.hardware = 'new'
  assert.equal(frozen.scope.hardware, 'cpu')
  assert.equal(checkDrift({ ...frozen, artifact: 'changed' }, frozen.scope).enabled, false)
})

test('T15 a sealed append-only review reproduces a failed approach, an expired checkpoint, a pivot and a supported challenger', () => {
  const result = reviewDemo()
  assert.deepEqual(result, reviewDemo())
  const { history } = result
  assert.equal(verifyReviews(history), history.at(-1)!.digest)
  assert.deepEqual(
    history.map((r) => r.decision),
    ['replace', 'checkpoint', 'fallback', 'replace', 'advance'],
  )
  const last = history.at(-1)!
  assert.notEqual(last.nextArtifact, last.plan.frozen.artifact)
  assert.equal(last.previous, history.at(-2)!.digest)
  assert.throws(() => verifyReviews(history.slice(1)), /digest|chain/)
  const altered = structuredClone(history)
  altered[0].result.evidence = 'changed'
  assert.throws(() => verifyReviews(altered), /digest|chain/)
  assert.throws(() => sealReview(history, last.plan), /fresh|family|campaign/)
  assert.throws(
    () => sealReview([], { ...last.plan, holdoutFamilies: last.plan.trainingFamilies }),
    /family/,
  )
  assert.throws(
    () => sealReview([], { ...last.plan, evaluationStarts: last.plan.trainedThrough }),
    /time/,
  )
  const plan = sealReview([], last.plan)
  const rollback = finishReview([], plan, { ...last.result, integrity: false })
  assert.equal(rollback.decision, 'rollback')
  assert.equal(rollback.nextArtifact, null)
  assert.throws(() => finishReview([], { ...plan, digest: 'changed' }, last.result), /digest/)
  assert.throws(() => finishReview([], plan, { ...last.result, adjudicated: false }), /adjudicat/)
  const breached = finishReview([], plan, {
    ...last.result,
    actual: { calls: 2001, seconds: 10, tokens: 500 },
  })
  assert.equal(breached.decision, 'rollback')
  const changed = finishReview([], plan, {
    ...last.result,
    observed: { ...last.result.observed, pins: 'new' },
  })
  assert.equal(changed.nextArtifact, null)
  const future = {
    ...last.plan,
    frozen: freezeCampaign('another', 'v1', last.plan.frozen.scope),
    evaluationStarts: 500,
    checkpoint: 510,
  }
  assert.throws(() => sealReview(history, future), /fresh holdout/)
  assert.throws(
    () => sealReview(history, { ...future, hypothesis: 'rank', holdoutFamilies: ['new'] }),
    /Retired/,
  )
  assert.throws(
    () =>
      finishReview(history, sealReview(history, { ...future, holdoutFamilies: ['new'] }), {
        ...last.result,
        at: 505,
      }),
    /block/,
  )
})

test('T15 refit is offline and sealed to development and later holdout families', () => {
  const last = reviewDemo().history.at(-1)!
  const sealed = sealReview([], last.plan)
  const { trainedThrough, evaluationStarts, trainingFamilies, holdoutFamilies } = sealed.plan
  const row = {
    id: '1',
    family: trainingFamilies[0],
    scope: 'fixture',
    cohort: 'test',
    split: 'development' as const,
    features: [1],
    difficulty: null,
    horizon: 3,
    boundary: 0,
    calls: 3,
    tokens: 12,
    seconds: 1,
    solved: false,
  }
  const development = { at: trainedThrough, row }
  const held = {
    at: evaluationStarts,
    row: { ...row, id: '2', family: holdoutFamilies[0], split: 'holdout' as const },
  }
  const fit = refitChallenger(sealed, [development, held])
  assert.equal(fit.artifact, last.plan.challenger)
  assert.equal(fit.report[0].holdout, 1)
  assert.equal(fit.report[0].probability.gate, 'inconclusive')
  assert.throws(() => refitChallenger(sealed, [{ ...development, at: evaluationStarts }]), /time/)
  assert.throws(() => refitChallenger(sealed, [{ ...held, at: trainedThrough }]), /time/)
  assert.throws(
    () => refitChallenger(sealed, [{ ...held, row: { ...held.row, family: trainingFamilies[0] } }]),
    /split/,
  )
})
