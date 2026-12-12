# Controlled diagnostics comparison

This protocol tests access to other workers’ failed proofs and Lean diagnostics. With no helper stage or intermediate successes, the adaptive allocator assigns one slot per branch per wave. The two team arms therefore isolate feedback sharing, including its context cost. Single-writer search also changes strategy and revision depth. None of these comparisons evaluates lemma reuse or establishes novelty.

Use Node 24.6+ at the repository root with the pinned Mathlib installation from [the setup guide](../../docs/mathlib.md). These commands make no model calls.

```sh
node benchmarks/study/plan.mjs --write
node benchmarks/study/check.mjs
node benchmarks/study/controls.mjs --run
node benchmarks/study/controls.mjs
```

Run the first command once on a fresh installation. It creates a manifest, sanitized prompt inputs and schedule in ignored `.data/v0.4` and refuses to replace them. The second rederives those bytes, lints the templates, simulates visibility on failures and exercises the estimator. The third runs an incomplete proof for each import in a separate offline worker. A failed import cannot count as a negative control. The last command checks existing evidence against the image, design and wrapper hashes.

## Design

Draw three distinct declarations in each combination of number theory or combinatorics and known or warmup. Reserve one additional warmup for a separate pilot. Exclude open, placeholder, reduction, replay, local and OEIS families. The seeded draw fixes assignment, not inference. Holdout refers to this project only. Inspect the scrubbed context before inference.

Run two passes of 12 matched triples. The order rotates and reverses to balance all six permutations per cell. Budget six proposals or an hour per run. One physical worker drains each frozen wave of three (one for single). Stop after a successful wave. The pilot is excluded from analysis. Review it and approve a separate numerical usage ceiling before the comparison. Never start live work from CI.

For the primary comparison use adaptive minus independent verification rates. Require all 72 adjudicated outcomes including faults before estimating. Keep repetitions and policies together and draw three targets with replacement per cell. The exact 531,441 ordered resamples give a descriptive percentile interval. A gain of at least ten percentage points with a positive lower interval bound and clean integrity checks warrants replication. This small panel cannot establish equivalence.
