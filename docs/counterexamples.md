# When a repair needs different mathematics

An arithmetic tactic can fail because it lacks a lemma, because it ran out of resources or because the proposed inference is false. The `counterexamples-v1` policy changes the next prompt only in the last case, after Lean has checked a concrete assignment twice. It is an experimental extension of [the specialist policy](specialist.md). Existing studies retain their original policies and closed allowances.

## Original decision rule

1. Match a rejected source digest and the compiler's exact line and column for one to four standalone `omega` failures. Ignore timeouts and unlocated errors. Preserve the original submission and verdict.
2. Wait until the controller has selected the same writer for another funded turn. Require its usual call, tokens, time and final verification reserve, plus three serialized verifier slots of 380 seconds each. Skip diagnosis if the extra time is unavailable. Recheck the remaining budget before reserving the writer. There is no extra writer call.
3. Run a diagnostic copy in the pinned isolated worker. The [Lean tactic](../benchmarks/campaign/counterexample.lean) reads the elaborated goal and local context at each failed step. Require the corresponding error at the shifted position. Reflect natural number variables, the local constraints and the goal into a small typed expression tree. Closed local theorems already proved in the script impose no additional variable constraints. Unsupported assumptions make the branch ineligible. No parsing of suggested counterexamples in compiler prose is involved.
4. [Search](../server/campaign/counterexample-search.ts) for an assignment satisfying every reflected premise and the negation of the goal. Try values 0 through 64 for at most six variables, pruning when a constraint becomes decidable. Stop after 100,000 nodes per branch. The grammar covers natural arithmetic, truncated subtraction, division, remainder, primality, equality, inequality, order and propositional connectives. Bounds on syntax and primality checks also apply. Exhaustion and absence of a small example leave the goal undecided.
5. Rebuild a closed conjunction of all instantiated premises and negated goals from validated expressions. [Check it](../server/campaign/counterexamples.ts) with kernel-reduced `decide` and the normal axiom audit. Require identical bytes and verdicts in two distinct workers. An initial rejection withholds guidance. Inconsistent confirmation or a verifier fault stops dispatch. An instrumented failure, a diagnostic certificate and a completed theorem have separate roles. Only the original verification path awards credit.
6. Record the source, search work, assignments, certificate and decision in the private ledger. Append the failed lines, assignments and local goals to that writer's feedback before hashing the next prompt. Ask for a different construction or a proved invariant that excludes the examples. For multiple prime witnesses, ask for a justified interval bound that makes the choices sufficient. Refuting a local inference leaves the requested theorem open.

## Adaptive diagnosis

`counterexamples-v2` extends the specialist and solo-first controller. The original redirected study stays on v1. The new policy runs only before an already funded follow-up. It cannot reopen a study, buy another turn or change the theorem.

### What failed?

The [extended Lean tactic](../benchmarks/campaign/arithmetic-slice.lean) also handles a bullet before `omega` and natural definitions such as `let m := max a 700`. It records any unsupported propositional hypotheses as an omission count. Missing counts, unsupported goals, unrepresentable variables and empty projections with omissions receive no guidance.

- With complete hypotheses a checked assignment refutes the local implication.
- With omissions it shows only that the recorded arithmetic is insufficient. The omitted hypotheses may exclude the assignment. The prompt gives the count and asks the writer to use the missing information or change the construction.
- A timeout, a missing witness or an unconfirmed certificate provides no mathematical conclusion.

The search extracts necessary linear inequalities from the premises and negated goal. It propagates lower and upper bounds with integer rounding, evaluates simple maxima and skips composites for prime variables. Every candidate must satisfy the full reflected expression tree, including nonlinear constraints. Each variable is bounded by 100,000. The search still stops at 100,000 nodes per branch. Up to four assignments share a closed certificate checked twice in separate Lean workers. A smaller node count measures search work only.

### What should the writer change?

[Pattern matching](../server/campaign/strategy.ts) runs only on confirmed examples. For complete linear contexts it compares conjunctions of the premises with the negated conclusion, normalizing strict inequalities, common factors, variable names, order and duplicates. This detects some direct arguments rewritten as contradictions. It abstains on unsupported forms and partial contexts. Separately, the controller flags successive increasing prime choices with the same upper ratio across changes of scale and chain length. This second signal describes a family of constructions. It cannot establish logical equivalence. Neither signal rejects a new proof. Live memory is scoped to the same writer, assignment and arm.

For a single closed lemma requesting arbitrarily large primes in a strict ratio window, the first confirmed chain failure can trigger [two templates](../server/campaign/exploration.ts). Waiting for a third writer turn would make this intervention unreachable in a two-turn assignment.

1. Choose the upper prime first and recover the lower prime from an increase in the prime counting function over the inverse interval.
2. If qualification fails, try choosing the lower prime first. Seek a prime divisor of a binomial coefficient that does not divide a smaller factorial.

Both templates introduce an **unproved** eventual bound. Neither has been shown easier than the original lemma. Lean must accept the reduction to the exact original twice, reject a blank prerequisite and reject the proof after binder deletion at the expected identifier. Inspect the compiled term for actual use. Before each optional check require 380 spare seconds beyond the full writer and verification reserve. Stop at the first qualified suggestion, withhold incomplete checks and halt on verifier or replay disagreement. Guidance includes the proposed premise and the tactics for deriving the lemma from it. No parent proof or other session transcript is shared. Only a complete, independently checked original earns a solution.

## Reproduce offline

On a clean checkout with dependencies installed, run

```sh
node --test tests/counterexamples.test.ts tests/exploration.test.ts tests/late-handoff.test.ts
```

These tests compare the search against independent enumeration on 100 small interval claims. They also cover malicious or ambiguous inputs, alternate witnesses, insufficient time, certificate rejection, replay disagreement, and prompt changes with no extra writer call.

With the [pinned Mathlib image](mathlib.md#run-the-checker) and problem snapshot, run

```sh
npm run specialist -- counterexample-controls
```

This uses an unrelated synthetic arithmetic mistake, a valid implication, contradictory premises, a counterexample outside the search region and an unsupported predicate. Only the first should redirect. A second example above the old bound must report an omitted coprimality hypothesis. No model login or private run is required.

With the original audited private records, run

```sh
npm run specialist -- counterexamples
```

The benchmark checks each historical rejection independently, confirms both branches in each submission, removes each certificate proof as a negative control and runs the four abstention cases. It uses a separate in-memory ledger to replay the real controller with fixed historical inputs and measured checker durations. The first prompt must match its archive. The second must include the first attempt's verified evidence, and the changed decision must replay without external calls. The final rejection is analyzed separately without scheduling a third turn. Check receipts stay under `.data/campaigns/checks`. Neither command can dispatch a model.

A changed prompt demonstrates that the controller can intervene. Only a prospective run can show whether a writer follows the guidance or solves more mathematics. Charge all verification time in any future comparison.

### Archived exploration

With the original specialist and redirected ledgers, replay receipts and pinned workers, run

```sh
npm run redirected -- explore
npm run redirected -- explore "$RECEIPT"
```

The first command rechecks the three archived failures of the same lemma and both conditional constructions in 22 isolated workers. It also removes each arithmetic certificate proof. The second uses the first command's 64-character receipt to verify the stored checks and regenerate the decisions without launching more workers. Both reproduce the first changed specialist prompt in an in-memory ledger, using recorded answers and durations. Replaying across the three scripts measures recurrence retrospectively. No prospective writer can access that combined history. The benchmark cannot dispatch a writer or award proof credit.
