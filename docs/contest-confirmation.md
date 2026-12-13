# Phase 3 · Fresh contest comparison

When a direct Lean proof fails, should the next writer start over or see the rejected proof and the corresponding diagnostic? This study tests a single operational choice. A result cannot identify the effects of feedback, seeing an earlier script and working with a different agent separately.

## Fresh problems and a fixed question

Start with the pinned [miniF2F source](contest-benchmark.md) and the [original comparison](paired-comparison.md). The [new selector](../benchmarks/minif2f/contest.ts) takes only unseen statements from Valid. It screens the full original panel, including the 48 sealed Test items, for family aliases, normalized templates, duplicates and near-duplicates. It also checks the new items against each other. No proof, source solution, outcome or historical win enters the assignment.

There are 78 eligible families. These comprise 11 AIME, 15 IMO, 36 AMC, 13 algebra and three number theory problems. The selector omits the two Mathd groups and the induction exercises. It interleaves the groups in a fixed sequence, with two AMC positions per round. It orders AMC exercises by decreasing question number and breaks ties using a seeded SHA-256 ordering. Remaining groups use the seeded order. Contest source and position are proxies for difficulty. Report the actual rate of compiler rejections and how often the two policies differ. Harder statements may produce more failures without producing more information.

The original 80 tasks and all earlier observations are excluded. This is a prospective comparison within a selected public benchmark. Public statements could have been in model training data. The family filter cannot rule out all mathematical equivalences.

## What changes between arms

Each target starts with the same direct writer. A verified first response ends that target for both policies. A format rejection or an initial check that exhausts its resource limit gives neither policy a usable Lean diagnostic and ends the target without credit. Only an actual Lean rejection triggers the paired comparison.

- **Retry** receives the same clean theorem packet as the first writer.
- **Handoff** receives that packet plus the first rejected tactic and the diagnostic captured by the checker.

Both follow-ups use clean ephemeral sessions with the same requested model, effort, instructions and limits. The ledger reserves both calls together. A sealed hash chooses launch and check order. Generations overlap within the pair, with no information flow between them. Each proof goes to a fresh isolated Docker worker and successful finals must pass a second check with matching receipts. There is no third attempt. No proof generator runs in CI.

The matched failure design follows [Li and Li’s comparison of Lean repair and fresh retries](https://arxiv.org/abs/2610.22698). Their work illustrates why recovering a failed proof is insufficient by itself. A fresh sample may also succeed.

## Evidence rule

The unit is one distinct family. Count each complete verified proof once per policy. An informative family is one where exactly one policy verifies. The directional test uses only these differences. Also report both-recover, neither-recovers, common successes and all unverified results, including invalid submissions and expired checks. Show the net gain divided by all screened families and separately by the triggered families.

A [matched sign test](https://pmc.ncbi.nlm.nih.gov/articles/PMC9447366/) focuses on the direction of the discordant pairs. This protocol checks only the following predeclared boundaries, stopping at the first one reached in either direction.

| Informative families | Minimum exclusive wins for one side | Maximum exclusive wins for the other |
|---:|---:|---:|
| 7 | 7 | 0 |
| 10 | 9 | 1 |
| 14 | 12 | 2 |
| 17 | 14 | 3 |
| 20 | 16 | 4 |
| 23 | 18 | 5 |
| 26 | 20 | 6 |

The [exact calculation](../benchmarks/minif2f/evidence.ts) starts with probability one at zero wins and losses. It splits each surviving path equally after a new difference under the null that the next informative sign is conditionally fair. It removes the mass that first crosses either boundary at each look. Across all seven looks the probability of any crossing under that null is at most **0.046880**. The cap and additional refusal rules can only reduce it. This is a design bound. It is neither a fixed-sample p-value nor the probability that a policy works. The conditional fairness assumption matters. In particular, changing model behavior across tasks or hidden dependencies can undermine generalization.

An operational recommendation also requires the winner to meet the boundary after reversing every exclusive win over a format or resource miss, have clean wins in two or more source groups and retain a gain of at least five percentage points over the full screened set under that adverse reassignment. If this check fails, the result is fragile. Stop and report it. No automatic promotion follows.

There are several ways to stop without a winner. Stop when no remaining planned boundary is reachable even with all future outcomes going one way. Stop after 24 screened if fewer than three checked rejections or no differences occurred. Stop when the pool or budget is exhausted. Do not add old observations or new problems to chase significance.

## Physical budget and audit

The global ceilings are 180 actual calls, 2.4 million reported input plus output tokens and three hours from ledger creation. Admission reserves enough for a complete family, including three calls, 90,000 tokens and 1,650 seconds. The last call or concurrent pair can exceed meter-based limits because the CLI reports usage after generation. Every charge is kept. Each generation has at most 420 seconds, with a 30,000-token threshold, and each Lean invocation has 120 seconds. Metering errors, overrun, environment drift, a failed replay or an unexpected worker fault halt the run. A measured first-check expiry is an unverified response within the budget. It supplies no mathematical rejection.

Physical cost counts shared work once. Each virtual policy also gets charged for the first response and its own continuation. Active time is the sum of generation and verification durations. Paired generations can overlap. Use campaign wall time for elapsed time. Setup and isolated preflight precede the campaign clock.

Run the following from a checkout with installed dependencies and the [pinned checker](mathlib.md#run-the-checker). Only the preflight command requires Docker.

```sh
npm run panel -- fetch
node --test tests/minif2f*.test.ts
node benchmarks/minif2f/phase3.ts rehearse
node benchmarks/minif2f/phase3.ts preflight
```

The rehearsal exercises a uniform synthetic failure stream and its low-yield stop without calling a provider. Preflight checks statement elaboration only. The [campaign entry point](../benchmarks/minif2f/phase3.ts) separates `seal` from `--live <digest>`. A seal requires a clean runner, the pinned statement set, both positive and both negative controls, and signed-in ChatGPT. There is no paid fallback or scheduled restart. A [hash-chained ledger](../benchmarks/minif2f/prospective.ts) binds each reservation, packet, proof, check, meter and decision. Use `node benchmarks/minif2f/phase3.ts audit` to reconstruct the retained report locally without additional model calls. Keep the plan, journal, raw tactics and observations under ignored `.data/phase3`.

## Handling a confirmed container memory limit

In the original protocol, a container killed for memory exhaustion stops the study. The runner retains every charge. A worker that produced no verdict supplies no mathematical evidence. Neither member of an interrupted pair can be counted as an exclusive win.

A narrower follow-up protocol can use the remaining assignments only after a documented memory kill on the first check of a pair, before the first statistical look. The original order, 4 GB worker limit, clocks and budget remain in force. The runner verifies the prior assignments and charges, excludes every previously offered family and seals the unused suffix. The independent comparison starts with zero wins for both strategies. Its error bound is conditional on the earlier history. Never combine the two series or use this path after a completed decision.

The `--suffix inspect` command checks the opening ledger and its local `memory.events` record. A new seal and one explicit launch are required. The new journal begins with the entire original chain. In the new block, a memory miss requires exit 137 plus ordered Docker `oom` and `die` events for the exact worker during its check. A first-check miss counts as unverified. Ambiguous exits and failures during replay stop the study. Use `node benchmarks/minif2f/phase3.ts --suffix audit` for offline reconstruction.

## Sizing a future study

Run `node benchmarks/minif2f/planning.ts` to see how much evidence a **fixed sample** could provide under hypothetical assumptions. The [calculator](../benchmarks/minif2f/planning.ts) reads no results and has no role in the sequential decision above. It assumes independent families with a common probability of disagreement and a common difference in verification rates. For each possible number of disagreements it computes the two-sided exact sign test at 5%, then averages the chance of detecting the correct direction over the possible counts. This is the [unconditional power calculation for matched pairs](https://www.ncss.com/wp-content/themes/ncss/pdf/Procedures/PASS/Tests_for_Two_Correlated_Proportions-McNemar_Test.pdf).

For example, suppose the policies disagree on 20% of families and the better policy adds five verified problems per hundred. A 48-family study has about a 6% chance of identifying the correct direction with that test. The first sample size reaching 80% is 658. These are design scenarios. They omit resource stops and additional robustness rules. Use them to decide whether collecting a new panel is worth the cost.
