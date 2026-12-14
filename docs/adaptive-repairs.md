# Phase 9 · Can a flexible repair budget solve more problems?

A repair competes with trying another theorem. [Phase 8](repair-priority.md) gave every six problems three local slots. Here the writer can spend any of six slots on either of two successive batches, then buy fresh attempts with the remainder. We compare distinct verified targets at equal call, token and elapsed ceilings. This is a prospective shared-work experiment. Deployment still requires independent live queues under G4.

## Independent benchmark

The [importer](../benchmarks/minif2f/proofnet.ts) pins [ProofNet-Verified](https://github.com/marcusm117/ProofNet-Verified/tree/57c4e00534b242138713909050dcaf2162e34c4b), a corrected undergraduate mathematics dataset. It verifies the original JSONL and license digests, discards solution and informal fields in memory, and pins the statement-only projection. It never imports upstream Lean files. Every writer gets a renamed theorem and the supported namespace declarations. Prior answers, exercise identity, textbook and other tasks stay out of the prompt.

Of 367 records, exclude 12 Putnam entries, 21 with helpers and 27 with unsupported syntax or context. Collapse multipart exercises, exclude near-identical symbolic templates and check against the pinned miniF2F validation and test pools and both Putnam imports. Exclude four unbound headers with implicit variables disabled. A joint isolated preflight checks all 272 surviving families against the local Lean and Mathlib pins. Nine textbooks remain. These filters cannot establish independence of mathematical content or exclude pretraining. This subset is not a leaderboard submission.

Use the seeded order in the importer. The first 270 families form 15 disjoint portfolios of 18. Never substitute the remaining two for an exposed case. The earlier journal must replay exactly at sealing. No prior outcome contributes to scoring.

## Spend 18 turns per portfolio

Every policy buys two consecutive batches of six rated medium first attempts. A checked rejection can receive one medium repair in its own retained conversation, with the original proof, technique note and Lean diagnostic. The rating was supplied alongside the initial proof. Complete means the writer reports knowing every mathematical step while allowing uncertainty about Lean. Break ties by seeded order.

| Policy | Use of the six discretionary turns |
| --- | --- |
| Flexible | Take only complete routes in order, carrying the balance from the first batch to the second. Either batch may take more than three. |
| Fixed priority, primary comparator | Take up to three per batch, complete routes first and then other checked rejections. |
| Seeded writer | Take up to three per batch in the original order. |
| Cost only | Take up to three per batch in increasing order of first-turn tokens, including cached input. |
| Fresh only | Spend all six on new problems. |
| Local complete only | Take only complete routes with a maximum of three per batch. This isolates the effect of moving slots. |

Every policy uses its remaining turns on the same ordered prefix of the third batch of six new problems. No repair is available there. Each batch's choices are journaled before its first repair. Final fresh positions are journaled with the second decision before seeing any third-batch outcome. The scheduler receives only current first attempts and prior selections. No shared outcome is purchased twice physically. Each policy pays for its own entire path. A blinded audit purchases all remaining eligible repairs, including partial routes, so a missed opportunity is observable. Those extra turns count toward physical spend alone.

Run up to three writers concurrently with six retained conversations and a single isolated Lean queue. Use signed-in ChatGPT only. No model substitution, third effort tier or API fallback. Preserve the Phase 8 source, meter, identity and replay checks. A credit requires two matching isolated Lean verifications. A failed first check cannot erase a sibling conversation. Stop for a failed replay, compromised identity, missing usage, guard failure or metered overrun. Keep all incurred charges.

Each portfolio allows 18 turns and 540,000 tokens per policy. Shared deadlines are 4,800 seconds per batch and eight hours overall. Reserve 30 physical calls, 900,000 reported tokens and 14,400 seconds before each portfolio. Maximum physical study size is 450 calls and 6.9 million tokens. Every turn uses a 420-second generation timeout and a post-call 30,000-token limit. Each Lean check has 120 seconds. Final-call overshoots remain possible. No restarts or budget renewals.

## Decision before seeing results

- Stop at a drained batch for two unknown checker faults in one batch or three cumulatively. Only completed portfolios enter policy comparisons. All costs remain visible.
- After four portfolios, stop for fewer than 12 eligible repairs, no verified repair across the full audit, or fewer than four changed choices relative to fixed priority. No early claim of benefit.
- At every portfolio boundary, stop if winning every remaining portfolio cannot meet the primary directional test, or if even six exclusive gains per remaining portfolio cannot reach five percentage points over the seeded writer and beat fixed, cost and fresh. Stop before a portfolio that cannot be reserved in full.
- Primary comparison uses the signed difference in distinct verified target counts versus fixed priority. Test with the one-sided exact binomial sign test over non-tied portfolios at 0.05 once at full size. Withhold this tail for incomplete studies and unknown checker faults. Report paired seeded 95% bootstrap intervals over whole portfolios and the fraction of the offered pool gained. Small or constant samples limit inference.
- Recompute outcomes under the lowest realized total tokens, lowest total active milliseconds and both caps jointly. Process each policy in chronological order, stopping before the first unaffordable whole call. Active time adds generation and checking. Shared elapsed time includes queuing and closure. These replays cannot recover separate deployment timings.
- Require the primary test, the [portfolio gate](../server/forecast/models.ts) against seeded and cost-only, positive lower bounds and a positive lead under joint resource matching against fixed, seeded, cost and fresh. Require those leads in the full comparison to exceed any unresolved exclusive verdicts. A passing screen warrants replication only. Inspect local complete-only separately before attributing gains to transferable slots. Never promote from these observations.

## Reproduce

After fetching the earlier pinned benchmark inputs, run the following without model access.

```sh
node benchmarks/minif2f/proofnet.ts fetch
node benchmarks/minif2f/proofnet.ts preflight
node benchmarks/minif2f/phase9.ts rehearse
node --test tests/minif2f-proofnet.test.ts tests/minif2f-priority.test.ts
```

The private operator stores the exact panel as `.data/phase9/panel.json` and registration as `.data/phase9/preregistration.md`. The [CLI](../benchmarks/minif2f/phase9.ts) supports `seal`, a single `--live <digest>` launch and `audit`. Audit reconstructs the assignment, choices, chronology, charges, exact source receipts, stop and report. Keep journals, prompts, research outcomes and preflight files local.
