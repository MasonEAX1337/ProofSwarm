// Cost-free sizing for a *future*, single-look paired study. This module has
// no access to the experiment, its stopping rule, its ledger or any provider.
import assert from 'node:assert/strict'

// Convolve a binomial PMF with one Bernoulli trial, in place.
function step(pmf: number[], p: number) {
  for (let k = pmf.length; k >= 0; k--) pmf[k] = (pmf[k] ?? 0) * (1 - p) + (pmf[k - 1] ?? 0) * p
}

export function fixedPlan(maxFamilies: number, disagreement: number, gain: number) {
  assert(Number.isInteger(maxFamilies) && maxFamilies >= 1 && maxFamilies <= 2000)
  assert(disagreement >= 0 && disagreement <= 1 && gain >= 0 && gain <= disagreement)
  const p = disagreement ? 0.5 * (1 + gain / disagreement) : 0.5
  const differences = [1],
    fair = [1],
    stronger = [1]
  const byCount = [{ correct: 0, opposite: 0 }]
  const curve = []
  for (let n = 1; n <= maxFamilies; n++) {
    // Build the conditional rejection probabilities for exactly n differences.
    // An exact two-sided sign test spends at most .025 on each direction.
    step(fair, 0.5)
    step(stronger, p)
    let tail = 0,
      correct = 0,
      opposite = 0
    for (let i = 0; i < n / 2; i++) {
      tail += fair[i]
      if (tail > 0.025) break
      correct += stronger[n - i]
      opposite += stronger[i]
    }
    byCount.push({ correct, opposite })

    // Average over every possible number of differences in n screened families.
    step(differences, disagreement)
    let detect = 0,
      reverse = 0
    for (let d = 0; d <= n; d++) {
      detect += differences[d] * byCount[d].correct
      reverse += differences[d] * byCount[d].opposite
    }
    curve.push({ families: n, detect, reverse })
  }
  return curve
}

if (import.meta.main) {
  assert.equal(process.argv.length, 2)
  const scenarios = [0.1, 0.2, 0.3].flatMap((disagreement) =>
    [0.05, 0.1].map((gain) => {
      const curve = fixedPlan(1200, disagreement, gain)
      return {
        disagreement,
        gain,
        detectAt48: curve[47].detect,
        detectAt78: curve[77].detect,
        firstSizeAt80Percent: curve.find((x) => x.detect >= 0.8)?.families ?? null,
      }
    }),
  )
  console.log(JSON.stringify({ design: 'future-fixed-two-sided-0.05', scenarios }, null, 2))
}
