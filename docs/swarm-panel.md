# ProofSwarm v3 · Six-problem evaluation

## Decision

Can the four persistent peers finish a theorem that **both** the persistent solo writer and four independent writers miss? If so, does the proof require mathematics from multiple writers? Count a solution as a swarm-only win only after both controls finish without solving that statement. Count proof-critical cooperation separately, using the same compiled dependency inspection and deletion checks as the [v3 pilot](swarm.md).

Keep the search code, prompts, model, effort, sandbox, verifier and per-assignment limits from revision `7a21c6b`. This revision includes the post-pilot Docker cleanup fix. The earlier pilot is a separate study. Its outcomes, interruption, sessions and unused budgets stay outside this evaluation.

## Fixed selection and execution order

Select known results from six distinct families, with no reference solution in the pinned inventory. Check historical exposure across the family, statement, module and aliases. The hand-selected problems require different kinds of mathematical work. Catalogue scores guided selection. They do not measure difficulty for these solvers. Model training exposure is unknown.

| Statement | Catalogue score | Order |
| --- | ---: | --- |
| MathOverflow 75792, integer complexity of powers of three | 42 | Swarm, solo, independent |
| Erdős 1142, classify numbers through 2⁴⁴ whose differences with smaller positive powers of two are prime | 32 | Independent, swarm, solo |
| Erdős 867, lower bound of 13/24 up to an additive constant for consecutive-sum-free sets | 31 | Solo, independent, swarm |
| Written on the Wall II, refute graph conjecture 23 on maximum-degree vertices and induced bipartite subgraphs | 43 | Swarm, independent, solo |
| Erdős 1194, arbitrarily large relative representatives of differences in a perfect difference set | 32 | Solo, swarm, independent |
| Erdős 1195, a positive-real set of infinite measure avoiding integer ratios of distinct elements | 32 | Independent, solo, swarm |

The [schedule](../benchmarks/campaign/swarm.ts) uses all six permutations of the three methods. Each occupies each position twice. Every method starts with the pinned statement and the same imported definitions. No session, observation or unused balance crosses assignments. Run assignments serially with up to four simultaneous writers and one Lean verifier. Use ChatGPT-authenticated Codex only.

## Budget and stops

Each method gets up to 1,000,000 reported tokens, 40 calls and six elapsed hours **per problem**. Across six problems that allows six million tokens per method, or 18 million tokens, 720 calls and 108 aggregate hours overall. Use the pilot's history-sensitive reservation, narrower rounds and verification reserve. Charge all concurrent calls, cached input and failures. Usage arrives after settlement, so the last round can overshoot.

Stop an assignment at verified success, voluntary retirement of all writers or insufficient reserve. Run the full fixed panel regardless of outcomes. Stop further dispatch on an operator stop, unknown usage, overrun, environment drift, integrity failure, unexplained worker failure or failed replay. Settle in-flight work. No substitutions, new attempts, automatic retries or expansion. Keep incomplete assignments unscored and include their costs.

## Analysis and verification

Report each original's verified status, all methods' solves, swarm-only wins, losses to either control, cooperative proofs and outcomes shared by all methods. Only original statements passing all verification controls count. Distinguish note citations and partial lemmas from essential cross-writer dependencies. Include both total reported tokens and totals excluding cached input, generated output, reasoning within output, calls, elapsed time, verifier time and Python usage. Compare time and tokens only on paired successes. Report costs across all assignments separately. Six selected problems can demonstrate a capability or reveal a recurring failure. They cannot establish general superiority.

Run `npm run swarm-panel -- status` before starting. On the pinned research checkout with the private history, `npm run swarm-panel -- rehearse 6` checks all identities, blank proofs, simple automation and the isolated program worker with zero model calls. The delegated operator can launch once via `npm run swarm-panel -- start 6 <digest>`. Use `npm run swarm-panel -- stop` to drain an active round. Reconstruct the journals with `npm run swarm-panel -- audit`. Retain the manifest, submissions and raw evidence locally under `.data/campaigns/swarm-v3-02/`.

## Completion and research freeze

The [public evidence package](../research/erdos1142/) records the results of all 18 assignments. The experiment closed with 13 verified originals and five reserve stops. The sole swarm-only result was the bounded Erdős 1142 classification. The frozen search revision is [e974b934](https://github.com/MasonEAX1337/ProofSwarm/commit/e974b934cca1581b898e0d109d2bd494609d9391). Keep the prompts, runner, verifier and target selection fixed. The public replay checks the completed proof without reopening the study.
