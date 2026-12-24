# Phase 2 · Does sharing a failed Lean proof help?

The [Phase 3 follow-up](contest-confirmation.md) tests the same retry decision on fresh families under a separate stopping rule. The two studies keep their results separate.

When a first proof fails, is the next call better spent starting over or giving a second writer the failed proof and its compiler diagnostics? A separate experiment asks whether two specialists can jointly prove a theorem under the same two-call limit. These questions test specific ways of coordinating writers. Neither identifies a general effect of agent count.

## Study population

Start with the [Phase 1 benchmark](contest-benchmark.md). The [assignment code](../benchmarks/minif2f/comparison.ts) excludes the first development representative of each group used for screening and the distinct induction family previously used for helper checks. All five Phase 1 writer items belonged to that screen. This leaves 23 distinct development families. Test remains sealed.

The fixed seed shuffles items within each group by SHA-256. Visit one per group in each round, with eight, eight and seven items respectively. Run serially on one machine. The first item and first round check that usage, verification and branch assignment work. Keep every family in the denominator. No recruitment based on observed outcomes.

## Matched policies

| Path | First call | Second call | Success |
|---|---|---|---|
| Independent retry | Direct writer | Fresh writer using the original packet and no history | Either complete proof passes twice |
| Diagnostic handoff | The same direct writer result | Fresh writer with that failed tactic and its Lean diagnostic | Either complete proof passes twice |
| Specialist pair | Prove the induction base | Prove the induction step independently | Both helpers check, the combined proof passes twice and removing either helper breaks it |

The first two policies share one actual first attempt. A verified first attempt ends both policies. A checked rejection triggers both follow-ups, even if the first follow-up succeeds. A seeded coin chooses the first follow-up order, which alternates across triggered pairs. An invalid first response is charged. Since it has no Lean diagnostic, both policies use the same single fresh fallback. Malformed tactics never enter Lean. The status and cost of every proposal stay in the ledger.

Each invocation runs in a separate ephemeral session with the same model and reasoning effort. The two retry prompts differ only by the previous proof and its own diagnostic. A candidate cannot access the other follow-up or the previous study. This follows the matched failure design in Li and Li’s [Repair, Retry, and the Cost of Hindsight](https://arxiv.org/abs/2610.22698). The treatment bundles a proof with feedback. An advantage would still leave their individual contributions unresolved.

Two eligible families have an induction interface. On each, also run the specialist pair independently of the direct result. Alternate whether specialists or the direct comparison start first. A failed base leaves no route to assembly and ends that arm. A successful base and step are recompiled together against the full statement. The harness requires two negative deletion checks with unsolved goals. Compare these results only with the two direct policies on these same families. The specialist exercise tests division of work within a theorem. It cannot establish transfer between problems.

## Resource accounting

Each policy gets up to two calls per target with the same limits. Each actual call reserves 25,000 reported tokens and 480 seconds. Generation can take up to 240 seconds. Each isolated checker has at most 90 seconds, clipped to the remaining call deadline. Input, cached input and output are accounted for by charging total input plus output exactly once. Include verification and all success replays in elapsed call time. The campaign clock also includes the gaps between calls. Setup and preflight are outside it.

A common attempt is billed once in physical usage and once to each policy that depends on it in the comparison. Summing the policy totals would double-count shared work. Equal limits permit different actual costs. Report the latter separately.

The single development campaign is bounded by 73 physical calls, 1,000,000 reported tokens and 5,400 seconds. The call bound allows 23 common attempts, up to 46 follow-ups and four specialist calls. Admit a target only if every possible remaining call for it fits the reserve. Metering arrives after generation. A single call may exceed its token allowance. A missing meter, overrun, worker fault, failed replay, configuration drift or exhausted reserve stops the study. A stopped campaign does not qualify for a comparative conclusion. A second launch cannot reset this ledger.

### Deterministic limits and interruptions

The original checker grouped a Lean recursion limit with process failures. The amended Phase 2 check distinguishes a normal compiler rejection when a tactic exhausts Lean's deterministic recursion or heartbeat limit. It requires error exit 1, a typed error located in the submitted proof and a subsequent axiom audit at the exact expected location. The added path can only reject. The original Phase 1 checker remains conservative. No resource setting changes.

An interrupted study stays ineligible for confirmation. The narrowly scoped `amend` operation checks whether the recorded failure at the end of the three-family opening block can be reproduced twice in fresh workers from the identical stored tactic. It requires matching rejection evidence, the original environment, the same prompt sequence and a fully metered, hash-linked ledger. No writer is involved. Only a separate `--continue <amendment digest>` invocation can run the remaining 20 families. This operation appends a protocol note, keeps the original charges, clock and order, and dispatches no further proposals on the opening families. The report separates the opening block, the prospective remainder and the exploratory combined count. The original events remain intact. The interruption and extra diagnostic checks enter total campaign wall time separately from the timed writer calls. No general restart or retry path is available.

### Independently bounded families

An expired check without a verdict carries no mathematical label. The [per-family runner](../benchmarks/minif2f/remaining.ts) supports a separate, exploratory block for untouched families when an earlier shared fallback reached its checker deadline. The spent families remain closed. The block commitment fixes the previous ledger tip, original start time, physical charges, previously unseen ordered targets and machine. Check the available subset with `node benchmarks/minif2f/remaining.ts inspect`. This operation requires the stopped journal and makes no writer calls.

The [block audit](../benchmarks/minif2f/blocks.ts) reconstructs the opening evidence and requires every later family to start from the preceding tip. The same campaign ledger enforces all original resource limits. Alternating order continues across the block boundary. A measured 90-second expiry on the first check of an individual proposal ends that family as unresolved and retains its charges. An early crash, missing usage, failed replay, expired replay or exhausted campaign still stops the entire block. A new family cannot reuse the previous family's inputs or budget. No earlier family can be issued another proposal.

Review this exploratory block with `node benchmarks/minif2f/remaining.ts audit`. Report offered, unresolved and complete counts, separate results by protocol, as well as the combined descriptive total. Missing outcomes must stay visible in the accounting. Never interpret a comparison restricted to completed pairs as the result for the full population. No command opens the evaluation set.

The read-only analysis command `node benchmarks/minif2f/remaining.ts analyze` first repeats this audit. It charges each policy for every relevant submission, including unresolved work. Its [sensitivity calculations](../benchmarks/minif2f/intervals.ts) answer two different questions.

1. How far could the observed difference move across the offered set? Assign every unresolved family to one side, then the other. This deliberately conservative range gives no sampling guarantee. A shared fallback may make some assignments impossible.
2. How much uncertainty could remain on new problems? Under a hypothetical model of independent, exchangeable families, invert the binomial tails separately for the two exclusive-win rates. Subtract the endpoints of simultaneous 97.5% marginal intervals to get a conservative 95% interval for the difference. Also report the exact conditional interval for the handoff share among discordant families, leaving it undefined if none differ. The selected development families do not establish exchangeability or generalization.

## Decision rule

The primary result is the number of additional distinct verified targets for diagnostic handoff compared with fresh retry, divided by all 23 families. Report the four paired cells, first successes, actual handoffs, invalid outputs, identical script copies and resource totals. A shared first success is a tie. Never count individual attempts, replays or helper proofs as additional families.

For a descriptive matched test, condition on the number of discordant families. Under independent fair signs, sum the two symmetric binomial tails, capped at one. With fewer than six discordant pairs even unanimous wins cannot give a two-sided value below 0.05. The development gate for considering a separate confirmation requires all 23 complete, at least six discordances, a net gain of at least five percentage points and a two-sided value below 0.05. A negative or inconclusive comparison leaves policy selection unchanged. No result of this command automatically opens evaluation or enables forecasts. The specialist subset is descriptive only.

## Reproduce without live spending

Use the [benchmark setup](contest-benchmark.md#reproduce-the-benchmark-without-a-model). From the repository root run

```sh
npm run panel -- fetch
node --test tests/minif2f*.test.ts
node benchmarks/minif2f/boundaries.ts
node benchmarks/minif2f/phase2.ts rehearse
```

The rehearsal drives both retry routes using synthetic rejections and audits the ledger in memory. Unit tests cover successful assembly, rejection of missing dependencies, prompt isolation, matched accounting and stop conditions. No CI step launches inference.

The [runner](../benchmarks/minif2f/phase2.ts) stores the plan, evidence and final report under ignored `.data/phase2/matched`. For a trial within the delegated scope, `seal` binds the clean code revision, CLI, model, hardware, worker, assignments and isolated preflight. The single-use `--live <digest>` command checks those bindings and requires signed-in ChatGPT. It has no paid API fallback. Use `node benchmarks/minif2f/phase2.ts audit` on the original machine to verify the retained records offline. The [ledger audit](../benchmarks/minif2f/matched.ts) reconstructs order, prompts, accepted proof sources, replay and deletion receipts, policy costs and outcomes. It issues no new proposals. Keep all private observations and raw diagnostics out of Git.
