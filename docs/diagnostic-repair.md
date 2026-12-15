# Phase 13 · Can compiler messages make targeted repairs faster?

Use an ordinary failed check to propose one small edit without another model, compiler call or conditional proof. Compare it with returning the full proof on the same failures. This is a new bounded development comparison. Keep all measurements, proof scripts, prompts and selections local. Never deploy a rule or estimate a success probability from this study.

## Locator

Lean's [structured messages](https://github.com/leanprover/lean4/issues/15139) carry positions. [Compiler-guided repair](https://arxiv.org/abs/2610.26942) motivates using local errors. Here the unit is an entire named lemma in a tactic proof. Preserve error positions relative to the exact submitted script when the ordinary isolated checker rejects it. A new receipt must have all error sites inside one supported right-hand side. Unsupported ranges abstain. For older receipts without coordinates, look for uniquely occurring quoted names, failing tactics, terms shown in mismatches or exact displayed goals. Require one consistent location. Never rerun old proofs to recover positions.

Use only a top-level named typed `have` with a single-line assignment, nonempty body, following tactics and a textual reference to the name in the suffix. Require the original source digest. Preserve the name, proposition and surrounding lines. Abstain on ambiguity. No diagnostic, including an exact position, certifies the rest of a proof. With no inferred location, leave the unrestricted repair option unchanged.

## Population and treatment

Use the same authenticated development input archive and filters as [Phase 12](targeted-repair.md), before any conditional Lean checks. Scan the full ordered list by diagnostic length and source digest. Take the first match per family, then at most the first 18, in multiples of six with a minimum of twelve. Do not condition on which locations passed the expensive check, what subsequently solved, or previous writer outcomes. Count prior family overlap and show results outside it separately. Do not open unused problems or include the two manually investigated families. The study measures a conditional repair decision on exposed failures. It cannot measure net coverage on a fresh stream of all problems.

Both arms receive the same original task, rejection, compiler text and explicitly uncertain hint. The targeted writer may replace only the lemma body. The whole-proof writer may change any tactics or perform the same local fix. No answer sharing, tools, retries, model changes or paid API. One fresh signed-in medium turn per arm per family, same model and schema, 30,000 reported tokens including cached input, 420 seconds for generation and 120 seconds per isolated check. Each original theorem needs two matching isolated receipts. Rejections, invalid outputs and limits retain their costs and score zero. Stop on metering faults, altered evidence or infrastructure faults.

## Three-writer comparison

Order families by a seeded digest, in matched triples. Run one triple at a time with three simultaneous writers and a serial verifier. Reverse which method runs first within each pair of triples, with seeded initial order. Each method has a separate accumulated wall clock, from the opening of each wave through settlement, including launch, verification and queueing. Pause that clock while running the other arm. Charge the entire one-time diagnostic pass on **all** candidates to targeted alone. Exclude common historical attempts, archive integrity checks, synthetic controls and later independent audits from the comparison. Report those costs separately.

Seal selection, timings, code, engine, machine, prompts and ordering before the first turn. Use up to 18 calls and 300,000 reported tokens per arm with 3,600 seconds overall. Reserve a full triple per arm before opening a matched group, including time for final verification. Metering is post-call and can overshoot. No re-entry after the start marker. Stop for exhausted reserves. Stop after twelve pairs if neither arm has solved anything or both deadline windows are already exhausted. No early positive finding. Partial studies are descriptive only.

## Decision

The main throughput score is distinct double-verified problems settled within **15 seconds per planned family of cumulative wall time** for each arm, with identical call and total token ceilings. The window is fixed before measurement and includes concurrent waiting. Keep and charge late work in the paired comparison. No credit for partial proofs or a first pass before the cutoff. Also show full equal-turn scores, actual active time including localization, and a fixed chronological prefix with 25 active seconds and 12,000 reported tokens per planned family. Stop the prefix at the first unaffordable attempt. Give the previous smaller-realized-totals replay separately for comparability.

An efficiency signal requires a complete run with at least 15% less total active work, fewer or equal reported tokens, lower elapsed wall time, at least as many verified problems at equal turns and a strict lead at the fixed wall deadline. Report a paired block bootstrap interval for active-time savings, resampling whole triples with their comparison and charging the screen once per replicate. Use the existing seed and 2,000 draws. Fewer than six blocks or a nonpositive lower endpoint cannot support a reliable speed claim. A small sample cannot establish equivalent accuracy. Treat all signals as exploratory and keep the baseline active. Do not automatically scale or retune.

## Running

Use `node benchmarks/minif2f/phase13.ts rehearse` for a no-provider dry run and `node benchmarks/minif2f/diagnostic-controls.ts` for synthetic checks in the pinned isolated verifier. With the private archive, selection rule and registered protocol, use `phase13.ts seal`, then the explicitly invoked `phase13.ts --live <digest>` once. Use `phase13.ts audit` to reconstruct the comparison without proposals or new Lean checks.
