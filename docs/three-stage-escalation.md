# Phase 6 · Can we submit more usable proofs and spend more selectively?

A solver that returns an empty proof cannot learn from Lean. A solver that gets a useful rejection can try a repair. These are separate questions, with separate outcomes and spending decisions.

## What counts as an attempt

The [submission guard](../server/proofs.ts) records a fixed reason when a response fails validation. It discards rejected text, parser details and notes. It distinguishes malformed JSON, wrong fields, an oversized note, empty proof, character or line limits, placeholders, commands, comments, control characters, prohibited symbols, a leading `by` and trivial no-op submissions. The categories are ordered, so each rejected response has one reason. This cannot identify why a response was rejected in an earlier run that saved no reason code.

The [new request](../benchmarks/minif2f/submissions.ts) uses a nonblank string pattern in the [Codex app-server](https://developers.openai.com/codex/app-server/) output schema. It asks for the best concrete tactic attempt even under uncertainty. The checker still validates the returned text. There is no local insertion, shortening or retry to convert a bad response into a Lean attempt.

The generic command filter also matches some mathematical names. Both fresh arms allow the exact, case-sensitive references `Polynomial.eval`, `Polynomial.eval_C`, `Polynomial.eval_X`, `Polynomial.eval_add`, `Polynomial.eval_mul`, `Polynomial.eval_pow`, `MvPolynomial.eval` and `Matrix.trace` for that one lexical test. The submitted Lean source stays intact. Raw commands, bare `eval` and `trace`, arbitrary suffixes and general metaprogramming remain prohibited. A pinned algebra control exercises every allowed name, then checks that deleting the body fails. The revised prompt requests qualified names on affected statements. This tests the **combined submission changes** under a common validator. It cannot isolate the effect of each instruction or the schema.

### Qualification

The [diagnostic step](../benchmarks/minif2f/qualification.ts) uses 16 already exposed families from [Phase 5](adaptive-escalation.md). Take eight invalid responses with at most 64 output tokens after subtracting reasoning, four other invalid responses and two each with a verified or rejected proof. Select and shuffle by seeded hash. Compare one independent medium response per format with a common guard. Both formats must supply substantive tactics. The release criteria are at least 12 revised Lean verdicts and no more invalid submissions than the original. The diagnostic stops at 32 calls, 510,000 reported tokens or 60 minutes. Deliberate enrichment for previous failures makes these data unsuitable for estimating a general improvement. The exact-name fix and associated guidance are separately checked after qualification and before the fresh comparison.

## Fresh problems

The [selector](../benchmarks/minif2f/third-panel.ts) uses the [previously pinned PutnamBench archive](https://github.com/trishullab/PutnamBench/tree/5fb50bbcdc24954889e571005dee91c199384360/lean4) and statement-only extraction. Exclude all earlier panels, including interrupted assignments, qualification problems, all 48 reserved miniF2F Test families and all detected family or template overlaps. Exclude one exact header whose universe is undetermined under the pinned toolchain. Preflight every selected proposition in isolated Lean before generation.

Select the shortest admissible headers in each band with seeded tie breaks. Order by an independent hash within each band and interleave in shuffled blocks of five with two early and three late slots. This yields up to 48 problems from positions 1–3 and 72 from 4–6. Position is an imperfect difficulty proxy. Public contest material may have been seen in training. The estimates pertain to this solver, selection and verification environment.

## Prospective comparison

1. **Initial proof.** Ask one medium writer using the revised format. Accept only a proof with matching receipts from two fresh, isolated Lean workers, including the source, toolchain and axiom audit. A success credits all policies. Invalid responses and measured checker resource misses end the problem without credit.
2. **First repair.** After a checked rejection only, ask the original medium writer in the same conversation. Give it the initial script, short technique note and actual compiler feedback. This defines the two-call medium baseline.
3. **Final review.** Only a second checked rejection admits both fresh reviewers. Send the identical first failure packet to a new medium conversation and a new extra-high conversation. The second failure controls eligibility. Neither reviewer sees the second script, its errors, the competing review or any hidden reasoning. This tests the information available in the original exploratory replay.

The primary comparison is **medium → medium → extra high versus medium → medium → medium**. Both policies have the same opportunity count and feedback. The two-call policy measures the value of buying a third attempt at all. This design isolates the requested effort on the final attempt. It cannot distinguish a collaboration benefit, or estimate how a different handoff with both diagnostics would perform.

The first 40 problems also receive an independent original-format medium call. These controls are for submission measurement only. Their responses never enter the policies, repair triggers or context. A hash orders the paired slots. Generation can overlap and verification is serial. The [runner](../benchmarks/minif2f/third-study.ts) checks fresh conversation identities, the one retained thread, model, schema and prompt hashes, per-turn and cumulative usage, proof and diagnostic receipts, deadlines and the final ledger digest.

### Frozen decisions

The [decision code](../benchmarks/minif2f/third-evidence.ts) uses two-sided exact paired sign tests on discordant families. Under the null, directions must be independent and fair conditional on the eligibility pattern and discordances. Error allowances for the two submission looks and the one final escalation test sum to 0.05. These assumptions matter on a selected sample. Invalid outputs and timeouts keep their zero credit. They cannot create a fresh opportunity.

| When | Decision |
|---|---|
| 40 offers | Compare the fraction receiving a Lean verdict, either verified or rejected, at 0.002. Stop the study below 32 revised verdicts or four double rejections. |
| After 40 | End original-format controls if the improvement clears the first boundary or the revised net gain is under three verdicts. Otherwise extend controls through offer 80. |
| 80 controls, if reached | Test all 80 at 0.008. A partial extension has no second test. |
| First point with ≥40 offers and ≥24 double rejections | Stop spending if extra-high has no exclusive verification. |
| 40 third-call pairs | For each possible remaining pair count up to 20 and the remaining offers, compute the probability of an exact test crossing and a gain of at least 15 points on eligible pairs. Stop if even the best is below 10% under the favorable scenario of 20% wins, 5% losses and 75% ties. This is a spending rule. |
| 60 pairs or 120 offers, whichever comes first | With at least 24 pairs, test extra-high versus medium verification at 0.04. Early futility and resource stops are descriptive. Never add problems to improve the result. |

A strong positive signal also requires a gain of at least 15 percentage points on third-call pairs and 5 points across all offers, positive net gains where both reviews reached Lean, no reversal in either position band and at least 25% more aggregate reasoning tokens on extra-high reviews. Report both the paired disagreements and the all-offer denominators. Passing these checks would justify a separate deployment evaluation. The experiment cannot change the default scheduler.

## Resource accounting

The fresh experiment has independent ceilings of 440 calls, 5.8 million reported tokens and 12 hours. Require a whole-family reserve before starting. With a control, reserve five calls, 220,000 tokens and one hour. Otherwise reserve four calls, 190,000 tokens and one hour. Reserve each wave before dispatch. Limits are 30,000 tokens and 420 seconds at medium, 65,000 and 900 seconds at extra-high, and 120 seconds per Lean invocation. Metering is post-call, so a wave can overshoot. Stop on an unexpected overrun, missing usage, checker fault, mismatched replay or changed environment. A crash cannot refund a reservation. Use signed-in ChatGPT with no paid fallback.

Count the shared calls once physically and charge each policy its complete path. Include cached inputs and count reasoning within output. Track active generation plus verification separately from elapsed wall time. For each policy count complete problems in the fixed order under 2.5 million reported tokens and separately under three active hours. Also replay the smallest observed total across policies in each unit. Stop before the first whole problem that would exceed the allowance. These are descriptive cost replays. Real-time admission would require advance reserves and could have different latency and cache usage.

## Rehearsal and audit

With installed dependencies and the [isolated verifier](mathlib.md#run-the-checker), these commands need no model access.

```sh
npm run panel -- fetch
node benchmarks/minif2f/scaling-panel.ts fetch
node benchmarks/minif2f/escalation-panel.ts fetch
node benchmarks/minif2f/third-panel.ts preflight
node benchmarks/minif2f/phase6.ts rehearse
node --test tests/minif2f-submissions.test.ts tests/minif2f-third.test.ts
```

Live runs require a completed Phase 5 archive, private protocol files, a matching qualification and a clean pinned environment. Run `qualification.ts` with `seal`, then `--live <digest>` once, saving its report as `.data/phase6/qualified.json`. Verify against `audit`. Use `phase6.ts` with the same three modes for the fresh comparison. The seal binds the panel, prompts, controls, preceding exposure and preregistration. Both experiments use single-use local ledgers under `.data/phase6`. Keep all results, attempts and receipts private.

### Recovering from a diagnostic output limit

The host enforces a 1 MiB per-stream output limit. A typed stdout overflow on a first check is a measured resource miss. It earns no proof or Lean verdict and cannot trigger a repair. A truncated stream never enters the diagnostic parser. An overflow on replay, a stderr overflow, an unknown error or a missing meter still halts the run.

The [interruption review](../benchmarks/minif2f/third-recovery.ts) handles one narrowly defined case where a previously untyped checker error interrupted the first slot of a dual-format screen. Require a complete settlement, an intact prefix and two separate isolated reproductions of the exact revised source hitting that stdout bound. The queued control must have two identical, complete Lean rejections of its exact original source. This credits the control with a verdict and assigns zero verification to both. The private amendment binds all four receipts, source hashes, the original ledger tip, environment and protocol. Report diagnostic check time separately. Include a sensitivity analysis for the interrupted pair.

Use `phase6.ts amend` and the exclusive `--resume <digest>` only with this evidence. Replaying the prefix issues no proposals. The new ledger entry documents the interpretation without altering any earlier entry. The original clock includes the pause. Every earlier call and token remains charged. The runner admits only the next unseen problem, and keeps the original stopping rules. Report amended runs separately from uninterrupted replications.

### Terminal integrity faults

If the writer cannot authenticate a complete turn, discard its output and stop. Future failures record a fixed event category when available. Never infer the cause of a historical generic integrity error from token counts. A failed turn with usage still counts against the campaign.

For a metered integrity fault on a single opening attempt after the control window, run `node benchmarks/minif2f/phase6.ts inspect`. This read-only path validates the complete prefix and its stopping decisions, the last reservation and the meter. It reports the faulting exposure separately. The `physical` totals cover complete comparisons, and `charged` includes the failed turn. Without a complete breakdown, total reasoning tokens remain unknown. A completed submission comparison can be reported. An incomplete escalation comparison cannot produce a confirmatory result. The `audit` command still requires a completed experiment.

The ordinary proof writer uses the shared nonblank schema, concrete-attempt guidance and local submission validation. The forecast fingerprint includes the new instructions. Frozen historical benchmark prompts and the default allocation policy are unchanged. Getting feedback and solving the problem are distinct outcomes. Use verified problems per unit of time and per reported token to decide whether a more expensive strategy warrants further work.
