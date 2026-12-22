import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { adaptiveProbe, probe, shape } from '../../server/campaign/structure.ts'
import { TrialBudget, propose, writerRequest } from '../../server/campaign/trials.ts'
import type { BudgetLedger } from '../../server/forecast/ledger.ts'
import type { study } from './structure-study.ts'

const methods = ['direct', 'residue', 'pairs', 'adaptive'] as const
type Method = (typeof methods)[number]
// A timing recommendation is local to this exact request. Never bake
// noisy timing measurements into an audited campaign decision.
type Verdict = 'unresolved' | 'same_scope' | 'more_coverage'
export function recommend(
  verdict: Verdict,
  times: Record<Method, number[]>,
  incomplete: Method[] = [],
): Method | 'abstain' {
  if (verdict === 'unresolved') return 'abstain'
  if (verdict === 'more_coverage') return 'adaptive'
  if (times.direct.length < 4) return 'abstain'
  // Prefer the simplest equivalent method unless another wins by at least
  // 15 percent on at least three quarters of the paired rounds.
  let best: Method = 'direct'
  for (const challenger of methods.slice(1)) {
    if (incomplete.includes(challenger)) continue
    const cost = times[challenger]
    assert.equal(cost.length, times.direct.length)
    if (4 * cost.filter((ms, i) => ms < 0.85 * times[best][i]).length >= 3 * cost.length)
      best = challenger
  }
  return best
}
function measure(input: unknown, method: Method) {
  const digest = createHash('sha256')
  let count = 0
  const observe = (factors: [bigint, number][]) => {
    digest.update(factors.map(([p, e]) => p + '^' + e).join('*') + '\n')
    count++
  }
  const start = performance.now()
  const r =
    method === 'direct'
      ? probe(input, undefined, observe)
      : adaptiveProbe(input, undefined, method === 'adaptive' ? undefined : method, observe)
  const ms = performance.now() - start
  return { ms, record: { ...r, integerCandidates: count, trace: digest.digest('hex') } }
}
export function compare(input: unknown, repeats = 8) {
  const q = shape.parse(input)
  assert(Number.isInteger(repeats) && repeats > 0 && repeats <= 12)
  const arms = {} as Record<Method, ReturnType<typeof measure>['record']>
  const times: Record<Method, number[]> = { direct: [], residue: [], pairs: [], adaptive: [] }
  // Discard a warm-up per method. Rotate the order. Never use wall time in a campaign.
  for (let i = 0; i <= repeats; i++) {
    for (let j = 0; j < methods.length; j++) {
      const method = methods[(i + j) % methods.length]
      const { ms, record } = measure(q, method)
      if (i === 0) arms[method] = record
      else {
        assert.deepEqual(record, arms[method])
        times[method].push(ms)
      }
    }
  }
  const medianMs = {} as Record<Method, number>
  let reference
  for (const method of methods) {
    const values = times[method].toSorted((a, b) => a - b)
    medianMs[method] = (values[Math.floor((repeats - 1) / 2)] + values[Math.floor(repeats / 2)]) / 2
    const { status, excluded, truncated, trace, family, candidate, integerCandidates } =
      arms[method]
    if (status === 'budget') continue
    const scope = { status, excluded, truncated, trace, family, candidate, integerCandidates }
    if (reference) assert.deepEqual(scope, reference, 'Different coverage or candidates')
    else reference = scope
  }
  const verdict: Verdict =
    arms.adaptive.status === 'budget'
      ? 'unresolved'
      : arms.direct.status === 'budget'
        ? 'more_coverage'
        : 'same_scope'
  const recommendation = recommend(
    verdict,
    times,
    methods.filter((m) => arms[m].status === 'budget'),
  )
  return { q, verdict, recommendation, arms, medianMs, times }
}

// Only called after the controller has authenticated and reconstructed the old ledger.
export function evaluateArchive(
  rows: ReturnType<BudgetLedger['events']>,
  survey: ReturnType<typeof study>['survey'],
) {
  const ledger = rows.at(-1)?.digest
  assert.equal(ledger, '6638adacc44c9d895a091584a44ad1f3091791383fb998de642f471e75e4a53a')
  const replies = rows.flatMap((r) =>
    r.kind === 'settle'
      ? r.charges.map((c) => (c.evidence!.turn as { response: string }).response)
      : [],
  )
  assert.equal(replies.length, 4)
  const director = JSON.parse(replies[2]).jobs[0].brief
  const writer = writerRequest(replies[3], true, true)!.finding
  assert.equal(director.split('\n')[0], writer.split('\n')[0])
  const lab = new TrialBudget({ requests: 2, work: 20000, policy: 'adaptive-v1' })
  const repaired = [director, writer].map((text) => {
    assert.equal(propose(text), null)
    const r = lab.submit(lab.read(text)!)
    assert(r.status === 'found' && 'values' in r)
    return { status: r.status, values: r.values, steps: r.steps }
  })
  assert.deepEqual(repaired[0], repaired[1])
  const request = shape.parse(propose(JSON.parse(replies[0]).jobs[0].brief))
  const first = rows.find((r) => r.kind === 'decision' && r.detail.experiment)
  assert(first?.kind === 'decision')
  const archive = first.detail.experiment as { request: unknown; result: unknown }
  assert.deepEqual(archive.request, request)
  assert.deepEqual(archive.result, probe(request))
  const full = { ...request, width: 1000000 }
  const windows = survey.tests.filter(
    (t) => t.result.status === 'window' && t.request.powers.slice(-2).join(',') === '1,1',
  )
  assert(windows.length > 0)
  const controls = windows.map((t) => {
    const r = compare(t.request)
    const { trace, integerCandidates, ...baseline } = r.arms.direct
    assert.deepEqual(baseline, t.result)
    return r
  })
  const original = compare(request),
    expanded = compare(full),
    limited = compare({ ...full, steps: 100000 })
  const exact = expanded.arms.direct
  assert.equal(exact.status, 'no_witness')
  assert.equal(exact.truncated, 0)
  assert.equal(limited.arms.adaptive.status, 'no_witness')
  assert.equal(limited.arms.adaptive.truncated, 0)
  assert.equal(limited.arms.adaptive.trace, exact.trace)
  return { ledger, calls: 0, leanVerified: false, repaired, original, expanded, limited, controls }
}
