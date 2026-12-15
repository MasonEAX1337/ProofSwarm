# Phase 16 · Can Lean repair an unresolved reference without another writer?

The [Phase 15 shortlist](mathlib-retrieval.md) checks which declarations exist. This offline experiment tests their use in the actual failed argument. Its question is whether a type-aware choice can recover complete proofs that a literal substitution of the highest-ranked spelling misses. No new model proposals, held-out tasks, probability estimates or production changes.

## Method

[Lean's library search](https://lean-lang.org/doc/api/Lean/Meta/Tactic/LibrarySearch.html) and [goal-directed application](https://lean-lang.org/doc/api/Lean/Meta/Tactic/Apply.html) motivate a bounded search using the local proof state. Keep the previous list of up to eight checked names and its order. Do not read prior repair scripts or outcomes for the search.

1. Reconstruct a [diagnostic example](../benchmarks/minif2f/type-fit.ts) from the statement, opens and original failed body. Verify the source digest, the quoted initial error and identifier boundaries. Keep the original worker, imported Mathlib version, resource limits and submission filter.
2. [Replay](../benchmarks/minif2f/type-fit.lean) the tactic prefix to the first top-level tactic containing the name. Save that state. For each candidate declaration try the original arguments first. For a supported typed `have`, `exact` or `apply`, also try letting Lean infer arguments from the target and requiring all premises to close by assumption. Restore state after each attempt. Skip a name already present in the affected tactic. An unsupported location or failed prefix yields no recommendation.
3. Require the proposed global constant to occur in the elaborated assignment of a previously open goal. A successful fallback branch, an ignored simp hint or a local variable with the same spelling can otherwise produce misleading evidence. A match may still leave goals. Try the remaining tactics. Stop on the first complete kernel-checked term without placeholders or unresolved metavariables. All diagnostic examples deliberately fail and expose no declaration to the next worker.
4. To request writer hints, use `prioritize` with the diagnostic hits. It moves the complete match and then local matches forward, preserving rank within ties and keeping every other suggestion. A local match only shows use in a step. It does not imply all its premises were solved, the proof can be completed or the suggestion is necessary.
5. For complete matches reconstruct plain tactics from the original text. Allow only name substitution or a fixed application at validated UTF-8 byte offsets. Filter the resulting body again. Require the **original theorem**, its target check and axiom audit to pass twice in independent ordinary workers. Remove the proof body for one rejection control per solved problem. Never credit a diagnostic. Failure of a reconstructed proposal earns zero, with no retries.

This is bounded by the original shortlist, syntax coverage and Lean resources. It does not find arbitrary related lemmas, synthesize missing hypotheses or replace full proof repair. A failed search says nothing about mathematical impossibility.

## Frozen offline comparison

Use the complete Phase 15 material in its saved selection order. Condition on the same failed script and signature list. The lexical baseline takes the first suggested name, keeping its arguments. The type-aware method can submit only one reconstructed full repair. Credit an identical proposal to both and execute it once. Include all cases, including abstentions, invalid reconstructions and deterministic limits. Charge diagnostic work only to type-aware selection, report both totals and compare chronological prefixes under the smaller measured time allowance. Stop a prefix at its first unaffordable case. This is a comparison of two automatic policies on exposed development cases. It does not establish how a writer would react to reordered suggestions.

Freeze input identities, generated queries, revision, worker, controls, rules and pins before any archive checks. Use one isolated Lean worker at a time, 60 seconds per diagnostic and 120 seconds per ordinary check. Limit the study to 30 families and 1,200 seconds of measured worker time. Reserve a diagnostic and up to five ordinary checks before a case. Stop after 12 if neither a usable step nor a verified baseline repair has appeared. Stop on unexpected infrastructure faults or unverifiable records. Keep private receipts local. Count development, warm-up, controls, shared historical retrieval, replay and later audits separately.

At least three verified repairs and an incremental solve over lexical substitution are necessary to justify further work on direct repair. Check cost against the work avoided. Require at least 18 independent, untested eligible families with changed recommendations before designing a new three-writer comparison. No automatic model purchase or deployment.

## Running

- Run `node benchmarks/minif2f/phase16.ts controls` for synthetic tests against the pinned local Docker installation. These cover name selection, argument inference, discharge with and without local hypotheses, partial proofs, shadowing and unused alternatives.
- With the private Phase 15 archive, registered rules and protocol in `.data/phase16/`, invoke `phase16.ts seal`, then `phase16.ts run <digest>` once. This CLI has no model dispatch path.
- Run `node benchmarks/minif2f/phase16.ts audit` to reconstruct the inputs, search decisions, ordinary verdicts, checksums, costs and stopping decision without starting new Lean workers.
