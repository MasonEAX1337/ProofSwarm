# Phase 8 · Which failed proofs should get another attempt?

After a checked rejection, the original writer can try again with the proof, technique note and Lean diagnostic. A limited queue cannot afford every repair. We test whether putting writers who report a complete mathematical route first yields more **distinct Lean-verified targets per equal budget** than following the seeded order. The cost comparator checks whether a simpler rule would do as well.

## Freeze the question

Use the first 54 unoffered families after the 40-family prefix in the [Phase 7 assignment](difficulty-screening.md), in its existing seeded order. Check prior exposure against the audited journal and its exact archived report. Preserve the three remaining families and all miniF2F Test holdouts. Each of nine disjoint blocks contains six problems. The late exam positions are heavily represented. Results cannot establish transfer to other populations or exclude pretraining.

Give every problem a fresh ephemeral medium writer using the unchanged rated prompt. A complete rating means the writer reports knowing every mathematical step, even when uncertain about Lean. Only a checked first rejection is eligible. Within each block commit all three selections and the six first settlement hashes to the journal **before any repair**. Each queue takes up to three eligible targets, breaking ties by assignment order.

| Queue | First choices |
| --- | --- |
| Seeded writer | First eligible in the original order, independent of completion time |
| Cost only | Lowest metered first-turn total tokens, including cached input |
| Priority | Complete route first, then partial and none together |

Give each eligible problem one medium repair in its original conversation. Order physical repairs by a separate seeded hash of the statement. Unselected repairs supply the random-order comparison. No outcome enters another writer's prompt. Every queue pays for all probes and its own selected repairs. Shared work costs the same on each applicable path and runs just once. No extra-high turn, new proof agent, model substitution or paid API.

Each queue has at most nine turns and 270,000 reported tokens per block. All three face the same 4,800-second block deadline and the same campaign deadline. The evaluator reserves a full 12-turn block before starting it. The overall evaluator and every policy are bounded by 2.1 million tokens and three hours, with up to 108 physical turns and 81 turns per policy. Each turn has a 420-second model timeout and a post-call 30,000-token limit. The provider meters after completion. An overrun is charged and halts the experiment. Actual spend can differ under equal limits.

## Interruptions and stops

At most three proposals run concurrently. Keep up to six conversations open. Serialize the isolated Lean checkers, allowing 120 seconds per check. Require the exact source to pass twice with the pinned worker and matching audit. An isolated first checker exception leaves a charged unknown and preserves sibling conversations. A recognized declaration, time, output or memory limit remains a distinct non-verification. Neither an invalid submission nor an unchecked first attempt buys a repair. An assertion, failed replay, broken writer identity, missing usage, reservation error or integrity failure stops admissions. Drain active lanes. Preserve the journal without retrying or replacing an exposure.

Stop after a block with two unknown checker faults or three cumulatively. After four blocks stop for fewer than 12 eligible repairs, zero verified repairs across all opportunities, or fewer than two replacements of seeded choices. Stop if even three exclusive wins per remaining block could no longer reach the minimum gain, beat cost or attain five changed choices. Stop before a block whose full reserve cannot fit. No early success declaration. Do not extrapolate a partial comparison to the planned panel.

## Analysis and decision

1. Count each verified target once per policy, including direct wins. Keep all offers in the denominator. Report calls, tokens, active time and shared elapsed time. Active time adds generation and checking without charging one writer for another writer's checker. The shared clock includes waiting, barriers, setup and closure inside the blocks. It cannot measure how fast three separate deployments would finish.
2. Report paired gains and seeded 95% bootstrap intervals by whole block using the [portfolio comparison](../server/forecast/models.ts). Nine blocks provide limited precision. Require at least five changed selections versus the seeded writer and all nine blocks without unknown checker faults for the random-order check. Use the [hypergeometric distribution](https://stat.ethz.ch/R-manual/R-devel/library/stats/html/Hypergeometric.html) for each block's uniform selection without replacement. Convolve the block distributions to find the fraction of random queues that match or beat priority on the observed outcomes. This conditional benchmark assumes outcomes survive reordering.
3. Also match realized compute. Charge all first attempts, then process repairs in block and policy order until the first whole call that cannot fit. Use the smallest observed policy total for tokens, active milliseconds and both together. These sensitivity checks reuse observations and cannot measure a separate live deadline.
4. Recommend independent replication only if priority gains at least five percentage points against the seeded writer, beats cost, both paired lower limits exceed zero, the random-order tail is at most 0.05 and priority still wins against both under joint matched spend. Unknown outcomes receive no proof credit. Inspect missing verdicts before drawing conclusions. This is a prospective shared-work screen. An independent live portfolio comparison is still required for deployment. Keep probabilities, predictive stops and the new scheduler disabled.

## Reproduction

With the pinned statement archives present, run `node benchmarks/minif2f/phase8.ts rehearse`. It exercises synthetic writers, early stopping and ledger replay with zero provider proposals. Run `node --test tests/minif2f-priority.test.ts` for full-length, interruption, budget and tamper tests.

For the registered local campaign only, `seal` binds the private registration, prior audit, environment, preflight and controls. A single `--live <digest>` invocation is permitted. `audit` rebuilds every decision, prompt, charge, queue and report from the private journals without proposals. Never delete a start marker or use a fresh directory to repeat exposed trials. Keep all evidence under ignored `.data/phase8/`.
