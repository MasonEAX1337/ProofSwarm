# Pilot protocol and results

**Unit of analysis** is a local theorem. Pair runs by problem and cohort, then compare policies on matched targets. The eight development tasks were used while writing the tactics. The separate A119591.H1 replay was added later and is excluded. The original pilot used local.json using Lean 4.19.0, Std, three slots, nine attempts and ten minutes maximum per arm per problem. The CLI alternates policy order by problem. No Codex model, Mathlib, external solution text, or paid inference was used.

| Target | Independent attempts | Adaptive attempts | Both solved |
|---|---:|---:|---|
| E399 finite factorial case | 9 | 6 | Yes |
| A119591 three prime witnesses | 9 | 6 | Yes |
| E1136 residue lemma | 6 | 6 | Yes |
| PS101 triangular sum | 9 | 9 | Yes |
| PS102 list reversal | 6 | 6 | Yes |
| PS103 order under addition | 9 | 9 | No |
| PS104 recursive doubling | 9 | 9 | Yes |
| PS105 product expansion | 9 | 9 | No |

Each attempt is one tactic proposal checked against a supporting lemma or final theorem. A batch completes in full before early stopping. A helper alone never counts as a solve. Successful final proof files include any supplied lemma and a named axiom report. Exact repeats count identical generated source files after their first occurrence within a run. A shared supply counts when one branch receives a verified lemma from another branch, whether or not its final proof depends on it.

For each slot, the adaptive allocator maximizes reward / visits + √(2 log(1 + total visits) / visits), exploring unvisited branches first. Each checked lemma earns one point. Slots already assigned in that batch count as virtual visits. Strategies start with distinct ordered tactic portfolios. Applicable tactics are filtered using the declaration context. Adaptive workers also share unsuccessful actions and avoid exact repeats while alternatives remain.

Both arms solved 75%. Attempts per solved task including failures were 11 and 10. The difference came from two small finite problems. In both, sharing failed actions moved the successful decision tactic earlier. Neither task had a supporting lemma. **These data cannot attribute an improvement to the bandit or lemma sharing.** The bundled treatment changes multiple mechanisms, and one attempt can be much more expensive than another. Repeating this deterministic benchmark checks reproducibility, not statistical confidence.

## v0.2 local repair study

The [repair trace](repair.json) uses the same eight targets, budget and concurrency with the deterministic script generator and isolated Lean checks. Run `npm run benchmark -- --generate` to repeat it. Each batch drains before the next. The conditions differ from the fixed portfolio in proposal ordering, lemma allocation, and the use of diagnostics. Docker startup adds time. Comparing raw attempt counts across versions cannot isolate the effect of compiler feedback.

| Policy | Verified | Attempts | Identical source repeats | Cross-branch lemma supplies |
|---|---:|---:|---:|---:|
| Independent | 8/8 | 36 | 10 | 0 |
| Adaptive | 8/8 | 33 | 0 | 6 |

Both policies spent three attempts each on E399, A119591, E1136, PS101 and PS103, and six each on PS102 and PS104. Only PS105 differed, with nine independent attempts and six adaptive attempts. The generator was developed on these targets. The results demonstrate successful local execution and cannot be generalized to unseen problems or model inference.

## Follow-up study

1. Freeze a larger held-out set of reviewed, pinned Lean targets stratified by domain and difficulty. Separate training, development and evaluation declarations. Record dataset and toolchain hashes. Exclude known duplicates and upstream solutions from prompts.
2. Pre-register the primary comparison and minimum effect of interest. Use the same pinned model, CLI version, per-proposal reasoning settings, concurrency and timeout. Randomize order within each pair and repeat independent model samples. Disable memory across arms.
3. Compare independent, shared failures only, shared failures plus lemmas, and full adaptive scheduling. This isolates the effect of each change. The current implementation exposes independent and full adaptive as well as a single-worker control.
4. Report paired solve differences with confidence intervals resampled by problem. Show discordant pairs, attempts, measured input and output tokens, cached tokens, wall time, errors and missing usage. Count tasks solved within a common **observed** token threshold only at fully completed batch boundaries. Do not call the CLI cap a hard token budget.
5. Audit proof files separately. Distinguish local verification, upstream acceptance, and independently assessed novelty. Report negative findings. Do not count a benchmark replay as a discovery.
