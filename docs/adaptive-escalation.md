# Phase 5 · Is a costly reviewer worth using after a Lean rejection?

A medium-effort writer tries each statement once. A checked Lean failure is the only trigger for further work. The main question is how many additional problems a policy verifies when it hands that failure to an extra-high-effort reviewer instead of letting the original writer continue at medium effort.

[Phase 4](effort-comparison.md) varied reasoning effort from the first call onward. That means the two effort levels could generate different errors on different sets of problems. Here every strategy starts from the **same first response**. This follows a useful experimental control from [Li and Li on verifier feedback](https://arxiv.org/abs/2610.22698), who hold the preceding failure fixed when varying the repair conditions.

## The three choices after rejection

| Policy | Conversation | Repair effort | Question |
|---|---|---|---|
| Continue | Original | Medium | What can the first writer fix itself? |
| Handoff | Fresh | Medium | What changes if we switch writers at the same setting? |
| Escalate | Fresh | Extra high | Does spending more on the reviewer help? |

The main comparison is **escalate versus continue**. It measures the practical decision to change both context and effort together. Comparing escalate with handoff helps isolate the effect of the repair budget. Comparing handoff with continue holds the requested effort fixed. Both secondary comparisons are descriptive. Testing a continuing writer at extra high, resampling without feedback and starting at extra high would each require a different comparison.

These are separate ephemeral conversations with the same model. Each repair gets identical explicit task, script, public technique note and diagnostic bytes. Only the original thread can also retain its previous state. A hash sets dispatch and verification order. The three responses may generate concurrently. Writers cannot see one another's repairs. The checker runs one submission at a time.

Each policy gets at most two calls per problem. A first-pass verification counts for all three. Invalid first responses and measured resource misses earn zero and end that problem. Only a checked rejection triggers the repair wave. For every success, two independent, isolated Lean workers must produce matching receipts for the exact statement, proof, checker version and axiom audit. The system retains the final tactics, public note, checker evidence, hashed conversation identifiers and usage counters locally. It does not record private reasoning.

## Harder problems without selecting on outcomes

The [selector](../benchmarks/minif2f/escalation-panel.ts) verifies the SHA-256 digest of the [pinned PutnamBench archive](https://github.com/trishullab/PutnamBench/tree/5fb50bbcdc24954889e571005dee91c199384360/lean4) before extracting the Lean source directory and license into temporary storage. It admits single statements using Mathlib, simple namespace opens and a bare placeholder. It rejects files with answers, auxiliary definitions, local notation or supplied proofs. Each accepted statement retains the original namespace opens and mathematical header. Prompts omit the upstream name, documentation and source file.

Exclude every family, normalized template and near-copy identified by the [existing screen](../benchmarks/minif2f/panel.ts) against the locked miniF2F panel, the full contest cohort, all Phase 4 assignments including interruptions, and the other selected statements. The 48 reserved Test families stay sealed. The study also verifies the previous exposure chain before sealing. All new tasks must elaborate under the isolated toolchain before launch.

The sample has 48 problems from positions A1–A3 and B1–B3 and 48 from positions A4–A6 and B4–B6. Within each band take the shortest admissible headers, with seeded tie breaks, and shuffle by statement hash. Each consecutive pair contains one of each band. This spreads the two bands through the run and keeps them balanced at every planned analysis. Position is a difficulty proxy. Short statements may be hard to prove. Public contest questions may have appeared in training. These sampling choices limit generalization.

## Evidence and early stopping

The unit is an offered problem family. Count a win when only escalation verifies, and a loss when only continuing verifies. Count all other families as ties. Divide wins minus losses by **all** offered families for the estimated gain. Report repair-only results separately. This keeps easy first-pass proofs and unproductive screening attempts in the accounting.

The [decision rule](../benchmarks/minif2f/escalation-evidence.ts) makes two planned comparisons using a two-sided exact paired sign test, also called the [exact McNemar test](https://pubmed.ncbi.nlm.nih.gov/33263202/). Conditional on the number of disagreements, the null model assumes independent fair directions. The two error allowances sum to 5% by the union bound. Stop at the first boundary crossed, even for evidence against escalation. A crossing alone cannot change the scheduler.

| Families screened | Action |
|---:|---|
| 16 | Stop for low yield if fewer than four first attempts triggered repairs or fewer than four expensive repairs reached a Lean verdict. |
| 40 | Test at 0.01. Stop if the separate upper bound on possible benefit is below 10 percentage points. |
| 64 | Stop for futility if conditional power under the favorable scenario is below 10%. No significance test here. |
| 96 | Test at 0.04 and finish. Never append families based on the scores. |

The 10-point practical threshold sets a high bar for using an expensive repair. A robust positive signal needs a test crossing, at least that much observed net gain, no reversal within either band, positive net on repairs that both received mathematical verdicts, and at least 25% more aggregate reasoning tokens for extra-high versus medium fresh repairs. A positive result would still need a separate prospective equal-resource portfolio evaluation before deployment.

Two spending checks limit unproductive work.

- At 40 and 96, use a one-sided exact binomial upper limit on the rate of escalation-only wins, spending 0.025 in each tail calculation. Since a loss subtracts from the gain, this is also a conservative upper bound on net benefit under an independent, identically distributed sampling model. Zero exclusive wins at 40 gives an upper limit of about 8.8%. This assumption is stronger than conditional sign fairness, especially on a deliberately balanced benchmark. Use the limit as a practical screen, without claiming equivalence or a universal upper bound.
- At 64, enumerate all allocations of wins, losses and ties for the last 32 families under a deliberately favorable scenario with respective probabilities 20%, 5% and 75%. Measure the probability that the primary test crosses in the positive direction and the gain reaches 10 points. The calculation omits additional consistency requirements. It is an optimistic planning scenario, without a fitted probability model.

## Resource accounting

| Resource | Medium | Extra high |
|---|---:|---:|
| Reported tokens per proposal | 30,000 | 65,000 |
| Maximum generation time | 420 s | 900 s |
| Per isolated Lean invocation | 120 s | 120 s |

The campaign limits are 384 calls, 5.6 million reported tokens and 12 hours from ledger creation. Before a new family, require at least four remaining calls, 225,000 tokens and 2,700 seconds. The conservative token reservation uses the largest possible repair limit for all three concurrent slots. The runner checks the actual tier limit for each response. Usage is reported after generation, so a wave can overshoot. Unknown usage, an overrun, a failed replay, a changed environment or an unexplained worker failure stops dispatch. A crash leaves its reservation outstanding. No restart or paid fallback is automatic.

Count the shared first attempt once in physical spending. Charge the full first attempt and any chosen repair to each separate policy. Count cached inputs once and include reasoning tokens within output. Active time includes generation and verification. Overlapping calls can make total active time longer than campaign wall time. These measures cannot be converted directly to hardware cycles or financial cost.

Compare total verified statements, proofs per million reported tokens and proofs per active hour. As a descriptive check, use the smallest observed total token cost among policies as a common allowance. For each policy, take the longest complete prefix of the sealed order that fits. Repeat with active time. Keep the offered denominator and report how many families were reached. This calculation uses observed costs in hindsight. A live scheduler would have to reserve resources before each proposal.

## Reproducing the setup

From a checkout with installed dependencies and the [pinned isolated checker](mathlib.md#run-the-checker), the following commands download public inputs, verify the statements, exercise synthetic proposals and run tests. They issue no model requests.

```sh
npm run panel -- fetch
node benchmarks/minif2f/scaling-panel.ts fetch
node benchmarks/minif2f/escalation-panel.ts fetch
node benchmarks/minif2f/escalation-panel.ts preflight
node benchmarks/minif2f/phase5.ts rehearse
node --test tests/minif2f*.test.ts
```

The [entry point](../benchmarks/minif2f/phase5.ts) separates `seal`, `--live <digest>` and offline analysis. Sealing requires the previous private exposure history, a clean runner, signed-in ChatGPT, the pinned verifier and all four controls. Only the explicit live command can issue mathematical requests. The synthetic rehearsal works on a clean checkout. Live research data stay under ignored `.data/phase5`. No scheduler is promoted automatically.

With the original local journals present, these commands reconstruct the decision path and [common-budget comparisons](../benchmarks/minif2f/escalation-costs.ts). Both check the signed-off plan, hash chain, all prompts, thread continuity, verification receipts, stopping rule and complete cost totals before returning results. Neither calls a model or reexecutes proofs.

```sh
node benchmarks/minif2f/phase5.ts audit
node benchmarks/minif2f/phase5.ts costs
```
