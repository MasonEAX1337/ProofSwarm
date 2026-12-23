// No model, shell, proof execution or live reservations. Use the same bounded
// operators as a campaign. Only archive review needs private local history.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { experiment, maxWork } from '../../server/campaign/experiments.ts'
import { compare } from './terminal-evaluation.ts'
import { TrialBudget } from '../../server/campaign/trials.ts'
import { hash } from '../../server/campaign/manifest.ts'
import type { Plan } from '../../server/campaign/director.ts'
import { derive, requestFrom } from '../../server/campaign/symbolic.ts'
import type { PendingValidation } from '../../server/campaign/structure.ts'
import { study } from './structure-study.ts'
import { crossCheck } from './experiment-control.ts'

function archive() {
  const path = '.data/campaigns/director-continuation-01/'
  const plan: Plan = JSON.parse(readFileSync(path + 'manifest.json', 'utf8'))
  assert.equal(hash(plan), '6e23e1110005847064181eb3314241d96d10e6f9e4541bc56755c0497568b121')
  const { cards, target } = plan.cases[1]
  assert.equal(target.id, 'HyperperfectNumber.two_hyperperfect_characterization')
  const examples = cards.flatMap((c) =>
    (c.hints ?? []).flatMap((h) => {
      const m = /^n=(\d+), proper divisor sum=(\d+),/.exec(h)
      if (!m) return []
      const r = experiment({ kind: 'check', n: m[1] })
      assert.equal(r.value?.properSum, m[2])
      return [{ card: c.id, ...r }]
    }),
  )
  assert.deepEqual(
    examples.map((e) => e.status),
    ['in_family', 'fails_equality', 'fails_equality'],
  )
  return { id: target.id, examples }
}

function benchmark() {
  const limit = '1000000000000000000'
  const start = performance.now()
  const primary = experiment({ kind: 'search', limit, steps: maxWork })
  const split = performance.now()
  const control = crossCheck(BigInt(limit))
  const end = performance.now()
  assert(
    primary.status === 'no_witness',
    'Unfinished search or unexpected candidate, review before reporting',
  )
  assert.deepEqual(primary.family, control.hits)
  for (const n of control.hits) assert.equal(experiment({ kind: 'check', n }).status, 'in_family')
  return {
    primary,
    control,
    ms: { primary: Math.round(split - start), control: Math.round(end - split) },
  }
}
const [input, ...extra] = process.argv.slice(2)
assert(
  input && !extra.length,
  'Specify structural, benchmark, archive, compare with one JSON shape, or one JSON experiment',
)
const pendingValidations: PendingValidation[] = []
function run() {
  if (input === 'structural')
    return study(undefined, undefined, (row) => pendingValidations.push(row))
  if (input === 'benchmark') return benchmark()
  if (input === 'archive') return archive()
  assert(!input.includes('\n'))
  if (input.startsWith('derive ')) return derive(requestFrom(input))
  const lab = new TrialBudget({ requests: 1, work: maxWork, policy: 'adaptive-v1' })
  const comparing = input.startsWith('compare ')
  const submission = lab.read('experiment ' + (comparing ? input.slice(8) : input))!
  if (comparing) {
    assert(submission.request?.kind === 'shape', 'Compare requires a valid shape')
    return compare(submission.request)
  }
  return lab.submit(submission)
}
const data = run()
console.log(
  JSON.stringify(
    {
      calls: 0,
      leanVerified: false,
      data,
      digest: hash(data),
      ...(input === 'structural'
        ? { pendingValidations, pendingDigest: hash(pendingValidations) }
        : {}),
    },
    null,
    2,
  ),
)
