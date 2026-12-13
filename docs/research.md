# Evidence for the research milestones

The [miniF2F benchmark](contest-benchmark.md) separates development calibration from held-out evaluation. It provides statement checks, a direct proof route and ten induction targets with two required helpers. Its own receipts and local ledger keep contest results separate from the official target catalogue and the predictive search archive.

The [paired development comparison](paired-comparison.md) charges the same initial proof to both policies and tests their next actions after a checked failure. Two further induction comparisons test whether specialist writers can jointly produce a complete proof. The two samples overlap. Report their outcomes separately.

Development code and synthetic tests alone cannot establish a performance improvement. Run the [diagnostics study](../benchmarks/study/README.md) and [specialist search](../benchmarks/team/README.md) separately. Private study files, provider output and SQLite stores stay out of Git. All live drivers require explicit invocation. No GitHub workflow starts inference.

| Milestone | Implementation | Evidence needed for a research claim |
| --- | --- | --- |
| v0.4 | Reproducible panel and schedule, frozen serial waves, isolated feedback, metering, receipt replay, paired estimator and exhaustive cross-check | Separately authorized and adjudicated 72-run comparison. The pilot is excluded. |
| v0.5 | Individually checked supporting propositions, named receipts, final inlining, deletion controls | A complete certificate must pass the upstream checker. Count use only on a relevant failed deletion. |
| v0.6 | Structured planner, dependency validation, closed conjunction and equivalence splitter, ready-step selection | Record attempted plans, invalid graphs, accepted helpers and blocked descendants on held-out targets. |
| v0.7 | Budgeted specialist prompts and round-robin versus adaptive allocation | Compare those two arms under identical graph rules, model settings and per-run budgets. Report the allocation and actual intermediate rewards. |
| v0.8 | Isolated persistent library with dependency replay and application counts | Freeze training memory before evaluation. Compare a cold start with a separately copied read-only training snapshot per arm, with writes confined to that copy. |
| v1.0 | Blinded certificate packaging and fresh offline replay | Independent replication, review of the mathematical statements and prior work, complete denominators and uncertainty. Kernel success alone cannot establish novelty. |

## Reproducing the engineering checks

Use the [Mathlib setup](mathlib.md) before running the integration checks. Linux CI includes a separate helper test. It reconstructs a **known reference**. The first [Linux check](https://github.com/MasonEAX1337/ProofSwarm/actions/runs/48929462007) verified a zero constant coefficient, a dependent substitution condition, the full reference, and rejection after deleting each helper. A [cross-target Linux check](https://github.com/MasonEAX1337/ProofSwarm/actions/runs/48932386647) closed and reopened the temporary library, rechecked both dependencies, then used them to prove the first coefficient on a different declaration. Both deletion controls broke the second proof. This scripted exercise tests the transfer mechanism. It supplies no comparison of model performance.

```sh
npm run build
REQUIRE_VERIFIER=1 npm test
npm run smoke -- --team
npm run mathlib:check
node verifier/official/helpers.ts
```

An audited local comparison can be checked with `node benchmarks/study/crosscheck.mjs`. This verifies estimates from the journal, including the result after removing affected triples. It makes no model calls. The public source release excludes all private study data and makes no performance claim.

The [matched panel protocol](../benchmarks/team/README.md#matched-analysis) freezes the assignment for the five-arm and memory comparisons separately. It requires separate verification receipts for accepted proofs before analysis.

The internal helper worker accepts a deliberately restricted subset of single-line closed propositions and direct Formal Conjectures imports. A pinned helper is valid only for its import and checker environment. Both internal and final checks run in isolated Linux containers. The full final theorem goes to the upstream checker. A positive helper audit alone earns no solved goal.

## Prior work and independent review

The [review guide](replication.md) connects earlier work on repair, decomposition, allocation and retrieval to the claims each experiment can support. It also describes how to check certificates before viewing policy assignments and then reconcile each digest with the run denominator.

## Interpretation

Pre-register matched targets, strategy prompts, seeded arm order, a usage ceiling and endpoints before each new comparison. Keep attempts, failures, tokens, verifier time and wall time for every arm. Separate access to more context from changes to allocation. Preserve incomplete blocks and report any exclusions. The paired comparison's numerical threshold is only a signal for replication.

Never count a replay or a synthetic provider fixture as a discovery. An independent evaluator should reproduce accepted certificates in a clean pinned environment and review the study selection, failed attempts, analysis and potential contamination. Seek explicit permission before sending any private files to other people.
