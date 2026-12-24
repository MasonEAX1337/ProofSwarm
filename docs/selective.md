# Selective cooperation on fresh Lean problems

## Decision

Can a persistent solver finish more difficult statements or finish shared successes sooner by asking a specialist to work alongside it? Compare against the same solver working alone. Include two independent persistent writers as a control for parallel search. The prior director sometimes used an entire turn to commission two writers while doing no mathematics itself. This experiment removes that planning turn and keeps the original solver working.

## Policy

The [search controller](../server/campaign/tool-search.ts) starts with one lead and no helper. The model decides whether a proposed split contains two independent, substantial facts. It requests help by setting `obligation` to `"2"` on the two-fact `decompose` action and describes its reasoning in `finding`. Empty means continue alone. A standalone delegation request is invalid. A numerical observation alone cannot trigger another writer.

Lean must accept the conditional proof using the two hypotheses before scheduling the pair. The controller checks capacity before the proposal and again after the verdict. It requires at least three remaining calls and three 65,000-token slots, plus the time reserve for two concurrent proposals and serialized verification. This leaves a call slot for repair, subject to actual time and token use. If the check consumes too much budget, the lead retains the checked split and works alone.

Once per problem, the lead can work on the first lemma while one fresh specialist sees only the target, its assignment and the checked split. Each is restricted to the assigned lemma or a stop. Both calls settle before checking starts. The lead receives both outcomes and can repair either branch. One verifier handles confirmation, assembly, independent replay, proof-term inspection and the negative controls. Count cooperation only when an accepted original requires work from distinct sessions and deleting each helper breaks its use. A specialist draft later rewritten by the lead alone cannot establish that dependency.

## Frozen pilot

Select known development statements from the pinned inventory using independent families, the private history and module aliases. These hand-selected variants test different proof obligations. The catalogue values describe selection only. No reference solutions or hints enter the prompts. Model training exposure is unknown.

| Problem | Catalogue score | Order |
| --- | ---: | --- |
| Erdős 413, greatest big-Omega barrier below 100,000 | 31 | Selective, solo, independent pair |
| Erdős 418, the specified family of noncototients | 32 | Solo, independent pair, selective |
| Erdős 675, translations of squarefree integers | 32 | Independent pair, selective, solo |

Use the [matched tool protocol](tool-match.md) with its authenticated initial resource observations in every arm. Each assignment gets eight calls including all coordination, 520,000 reported tokens and two elapsed hours. Each uses ChatGPT-authenticated gpt-6-astra at extra-high effort, isolated Python, the same Mathlib index and Lean feedback. No paid fallback. Run assignments serially, with at most two simultaneous model calls within an assignment. Neither unused budget nor observations cross assignments. The meter settles after each wave, so the last wave can overshoot.

End an assignment on a verified result, voluntary stop or insufficient reserve. End the pilot on unknown usage, overrun, drift, failed controls, session integrity failure or unexplained worker failure. Preserve the charges and all pending work. No replacements, retries or reopening of an existing ledger.

The two-problem scope ends after six assignments. In the three-problem scope, stop after six assignments if neither selective solver dispatched a specialist. This gate measures engagement independently of success. A third block is conditional and must be reported separately. The scopes share a single study lock and keys.

## Run and review

Inspect status before rehearsing. Under the [autonomous research policy](../AGENTS.md#autonomous-research-authority), choose the smallest scope that answers the question within the user’s limits. Record the choice and use the same count for rehearsal and launch. Both options share the same keys and cannot be combined.

| Count | Scope | Calls | Reported tokens | Aggregate hours |
| ---: | --- | ---: | ---: | ---: |
| 2 | First two problems | 48 | 3,120,000 | 12 |
| 3 | First two plus a conditional third | 72 | 4,680,000 | 18 |

Rehearsal checks all three statement identities, blank scripts, routine automation and a numerical control offline. Launch with the matching seal. The example below uses the conditional third problem.

```sh
npm run selective -- status
npm run selective -- rehearse 3
npm run selective -- start 3 MANIFEST
npm run selective -- stop
npm run selective -- audit
```

Use stop only to drain a running experiment. Results and raw sources remain private under `.data/campaigns/selective-01/live`. Audit the journals before reporting. Compare paired outcomes on every completed block, count costs for every assignment including interruptions, and leave missing outcomes unscored. Separate offered, requested, dispatched and proof-critical cooperation. Report time and tokens on shared successes, plus calls, cached input, reasoning, verifier and Python time overall. A small pilot can expose a bottleneck or motivate replication. It cannot support a general claim of superiority.
