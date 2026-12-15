# Phase 15 · Can checked Mathlib references rescue failed proofs?

Measure complete Lean proofs recovered after a compiler rejection for an unknown name. This is a separate development study. It does not estimate first-attempt coverage, solve rates on new families, or the effect of adding an agent. Keep the existing whole-proof writer as the default.

## Intervention

[LeanDojo and ReProver](https://arxiv.org/abs/2306.15626) motivate retrieving accessible premises. [LeanSearch](https://arxiv.org/abs/2605.13137) is another approach to finding relevant library declarations. Here the compiler already identifies a failing name. Use a local spelling and term search before considering model training or another service.

1. Enumerate imported theorem declarations in a [fixed program](../benchmarks/minif2f/premises.lean) under the exact pinned `import Mathlib`. Walk modules sequentially. Skip internal and private names, restrict the character set and deduplicate. The larger metadata output allowance is confined to this fixed program. It accepts no solver or benchmark input.
2. [Rank names](../benchmarks/minif2f/premises.ts) by shared identifier components, giving rare terms more weight, spelling overlap in character trigrams and a weak statement-context bonus. Exclude the rejected spelling. Use only catalog identifiers in a separate batched `#check`, up to 12 per query. Check both the source line and the name of the result. Discard unavailable, ambiguous or overlong suggestions. Never send a script, error or statement as a lookup command.
3. Give the repair writer up to eight whole signatures within 2,400 characters. Advise it to avoid guessing, check hypotheses and derive a result directly if needed. A shortlist certifies neither applicability nor completeness. The checker can reject a new unknown name, a bad application or a type mismatch. Never replace text automatically or block a valid local name on a spelling match.
4. Compare against the same full-theorem repair request without the added advice and signatures. This estimates the combined intervention. Both see the same statement, prior script and compiler log. Neither sees a sibling, a solution or later feedback. Both can replace any tactic. No extra turn for a bad reference.

## Sampling

Use hash-checked direct rejections from the six Phase 5–9 development journals. Retain the Phase 12 manual exclusions and omit all families selected for Phases 12 and 13. Require a nonempty log shorter than 4,000 characters without resource failure markers. Require an initial unknown constant or identifier message with a simple dotted or underscored name found literally in the failed script. These are unresolved references in context. Some may be locally scoped names. Field notation and type mismatches alone are ineligible.

Choose the shortest eligible log per family, breaking ties by source digest. Rank families by SHA-256 of `mathlib-retrieval-1|pick|<family>`. Keep up to 30 in multiples of six with a minimum of 18. Use no subsequent success or failure labels in selection. Do not substitute another case for an empty shortlist. Abort before purchase if any selected query has no checked suggestion. Freeze the material, index, signature receipts, prompts, machine, plan and assignment before running. New attempts on these previously exposed failures are development evidence only.

## Equal budgets and decision

Use [paired triples](../benchmarks/minif2f/paired-waves.ts) in seeded order. Run three independent signed-in ChatGPT writers side by side and one isolated verifier at a time. Alternate the first arm within paired triples of waves. A fresh medium turn gets 420 seconds and 30,000 reported tokens, counting cached input once. Each final check gets 120 seconds. Two identical successful checks of the original theorem are required. Invalid submissions, rejected proofs and resource limits retain their costs with zero credit. Stop on infrastructure faults or unaccounted usage. No paid fallback, retry or restart.

Use the same ceiling of 30 calls and 480,000 reported tokens per method. Reserve the next three calls at full cost for each arm, with 1,200 seconds per wave, inside a shared 3,600-second campaign. Per-call metering may overshoot and halts further purchases. Charge all selection, catalog construction, ranking and signature checking once to retrieval, including on a partial run. Limit this preparation to 360 seconds. Exclude identical historical attempts, archive validation, test fixtures, code development, replay and independent audits. Count launch, queue and verification in cumulative arm clocks. Pause each clock while the other method runs.

- Compare distinct verified theorems after the same number of repair opportunities under these caps. Also score completions by 20 seconds of arm wall time per planned family. Include late work in full totals.
- Replay fixed prefixes under 12,000 tokens and 35 active seconds per planned family and under the smaller of the two realized totals for each resource. Use the frozen family order and stop at the first attempt that cannot fit. Active work sums generation and checking, including preparation on retrieval.
- Stop at twelve pairs if neither side has verified anything. At every complete triple from twelve onward, stop for futility if winning every remaining pair could no longer meet both the effect and exact test thresholds. Never declare an early positive result. Report incomplete comparisons descriptively.
- Recommend fresh replication only after a full run, a paired gain of at least ten percentage points, a one-sided exact paired sign test at 0.05 or below, a strict lead at the smaller joint budget and no loss by the equal wall deadline. Show a descriptive paired family bootstrap interval on completion. No automatic deployment, continuation or retuning.
- Count first and any unknown-name messages, repeats of the original error, mentions of the failed spelling, and exact mentions of suggested names in both arms. The control writer does not see this list. Textual matches cannot establish what caused a proof to succeed. Fewer errors alone cannot pass the decision rule.

## Reproduction

Run `node benchmarks/minif2f/phase15.ts rehearse` for a no-provider comparison and `node benchmarks/minif2f/phase15.ts controls` for six deliberate typos and real Mathlib signature checks in the pinned sandbox. With the private archive and registration in `.data/phase15/`, use `seal`, then `--live <digest>` once. Use `audit` to reconstruct selection, prompts, receipts, timing, charging and the stopping decision locally without model or Lean calls. Keep proof data and the measured report local.
