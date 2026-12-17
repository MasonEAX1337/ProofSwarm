# When a repair needs different mathematics

An arithmetic tactic can fail because it lacks a lemma, because it ran out of resources or because the proposed inference is false. The `counterexamples-v1` policy changes the next prompt only in the last case, after Lean has checked a concrete assignment twice. It is an experimental extension of [the specialist policy](specialist.md). Existing studies retain their original policies and closed allowances.

## Decision rule

1. Match a rejected source digest and the compiler's exact line and column for one to four standalone `omega` failures. Ignore timeouts and unlocated errors. Preserve the original submission and verdict.
2. Wait until the controller has selected the same writer for another funded turn. Require its usual call, tokens, time and final verification reserve, plus three serialized verifier slots of 380 seconds each. Skip diagnosis if the extra time is unavailable. Recheck the remaining budget before reserving the writer. There is no extra writer call.
3. Run a diagnostic copy in the pinned isolated worker. The [Lean tactic](../benchmarks/campaign/counterexample.lean) reads the elaborated goal and local context at each failed step. Require the corresponding error at the shifted position. Reflect natural number variables, the local constraints and the goal into a small typed expression tree. Closed local theorems already proved in the script impose no additional variable constraints. Unsupported assumptions make the branch ineligible. No parsing of suggested counterexamples in compiler prose is involved.
4. [Search](../server/campaign/counterexample-search.ts) for an assignment satisfying every reflected premise and the negation of the goal. Try values 0 through 64 for at most six variables, pruning when a constraint becomes decidable. Stop after 100,000 nodes per branch. The grammar covers natural arithmetic, truncated subtraction, division, remainder, primality, equality, inequality, order and propositional connectives. Bounds on syntax and primality checks also apply. Exhaustion and absence of a small example leave the goal undecided.
5. Rebuild a closed conjunction of all instantiated premises and negated goals from validated expressions. [Check it](../server/campaign/counterexamples.ts) with kernel-reduced `decide` and the normal axiom audit. Require identical bytes and verdicts in two distinct workers. An initial rejection withholds guidance. Inconsistent confirmation or a verifier fault stops dispatch. An instrumented failure, a diagnostic certificate and a completed theorem have separate roles. Only the original verification path awards credit.
6. Record the source, search work, assignments, certificate and decision in the private ledger. Append the failed lines, assignments and local goals to that writer's feedback before hashing the next prompt. Ask for a different construction or a proved invariant that excludes the examples. For multiple prime witnesses, ask for a justified interval bound that makes the choices sufficient. Refuting a local inference leaves the requested theorem open.

## Reproduce offline

On a clean checkout with dependencies installed, run

```sh
node --test tests/counterexamples.test.ts tests/late-handoff.test.ts
```

These tests compare the search against independent enumeration on 100 small interval claims. They also cover malicious or ambiguous inputs, alternate witnesses, insufficient time, certificate rejection, replay disagreement, and prompt changes with no extra writer call.

With the [pinned Mathlib image](mathlib.md#run-the-checker) and problem snapshot, run

```sh
npm run specialist -- counterexample-controls
```

This uses an unrelated synthetic arithmetic mistake, a valid implication, contradictory premises, a counterexample outside the search region and an unsupported predicate. Only the first should redirect. No model login or private run is required.

With the original audited private records, run

```sh
npm run specialist -- counterexamples
```

The benchmark checks each historical rejection independently, confirms both branches in each submission, removes each certificate proof as a negative control and runs the four abstention cases. It uses a separate in-memory ledger to replay the real controller with fixed historical inputs and measured checker durations. The first prompt must match its archive. The second must include the first attempt's verified evidence, and the changed decision must replay without external calls. The final rejection is analyzed separately without scheduling a third turn. Check receipts stay under `.data/campaigns/checks`. Neither command can dispatch a model.

A changed prompt demonstrates that the controller can intervene. Only a prospective run can show whether a writer follows the guidance or solves more mathematics. Charge all verification time in any future comparison.
