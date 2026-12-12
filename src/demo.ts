import type { Run, Attempt } from '../shared.ts'
export const fixtures = [
  [
    'A253178',
    'Alternating binomial sum',
    '∑ₖ₌₀ⁿ (−1)ᵏ (n choose k) = 0,  n > 0',
    0,
    5,
    754,
    'Verified',
  ],
  ['A000108', 'Catalan recurrence', 'Cₙ₊₁ = ∑ᵢ₌₀ⁿ Cᵢ Cₙ₋ᵢ', 1, 4, 497, 'Verified'],
  [
    'A165004',
    'Primes in arithmetic progressions',
    'There are infinitely many primes p ≡ 1 (mod 4)',
    2,
    5,
    1263,
    'Running',
  ],
  ['A014574', 'The Basel problem', '∑ₙ₌₁∞ 1/n² = π²/6', 0, 3, 401, 'Pruned'],
  ['A002113', 'Fermat numbers', 'Fₙ = 2^(2ⁿ) + 1 is prime for n ≤ 4', 2, 4, 1046, 'Verified'],
  ['A000045', 'Fibonacci recurrence', 'Fₙ₊₂ = Fₙ₊₁ + Fₙ', 0, 3, 311, 'Verified'],
  ['A000290', 'Square numbers', '(n + 1)² − n² = 2n + 1', 1, 4, 332, 'Pruned'],
] as const
export const demoRuns: Run[] = fixtures.map(([id, name, goal, branch, agents, sec, status], i) => ({
  id,
  problem: id,
  target: { id, name, goal, field: 'Illustrative data' },
  policy: 'adaptive',
  agents,
  budget: 15,
  minutes: 30,
  engine: 'local',
  model: 'Demo',
  created: 0,
  elapsed: sec * 1000,
  status: status === 'Pruned' ? 'Exhausted' : status,
  attempts: [
    {
      index: 1,
      branch,
      state: status === 'Verified' ? 'verified' : status === 'Running' ? 'active' : 'pruned',
      stage: 'goal',
      started: 0,
    },
  ],
}))
export const demoGraph: Run = {
  ...demoRuns[0],
  status: 'Running',
  attempts: [0, 0, 0, 1, 1, 2, 2, 2].map((branch, i) => ({
    index: i + 1,
    branch,
    started: 0,
    stage: 'lemma',
    state: ['verified', 'active', 'pruned', 'verified', 'active', 'active', 'verified', 'pruned'][
      i
    ] as Attempt['state'],
  })),
}
export const feed = [
  ['Proof verified', 'A253178: induction proof completed (QED)', '14:27:36', 0],
  ['Launched subsearch', 'Strategy: modular arithmetic (2 agents)', '14:25:11', 1],
  ['Expanded search tree', '12 new proof states (depth 4)', '14:22:08', 2],
  ['Pruned branch', 'Contradiction detected in case split', '14:19:47', 3],
  ['Started proof search', 'Problem A253178 (5 agents, 3 strategies)', '14:18:03', 4],
] as const
