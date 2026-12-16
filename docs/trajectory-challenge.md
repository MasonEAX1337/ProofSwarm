# A harder test of sustained proof search

**Question.** Can a single writer with full Lean feedback solve a development theorem that requires constructing a finite path and proving a condition on every transition? Does a successful run actually use capacity beyond the small profile?

The [matched budget pilot](scaling.md) measures three independent sessions on each development problem. Only proceed here if the prior ledger shows all nine sessions verified, every trace fit the small profile and the independent replay receipt covers all nine original declarations. Keep the earlier selection, proofs and allowance frozen.

## One development problem

Use the same pinned PutnamBench archive. The previous importer excludes files containing a plain source note before the doc comment. Keep that importer unchanged for prior panels. In the extra pool, allow exactly one such line and retain its line break. The same restricted importer must then accept the remainder. Send only the mathematical statement and its namespace openings to the writer. Restore the complete source including the note for independent upstream verification.

Choose the unique advanced B6 statement in this pool asking for a sequence of finite vectors with an indexed transition condition. Reject any family, proposition or near-template conflict with the existing Putnam, miniF2F and ProofNet pools. Reconcile the private exposure history before sealing. Block an ambiguous selection. The shape rule followed inspection of public statements. This is an exploratory development target. A large statement or a late exam position cannot establish difficulty.

## Fixed stop rule

Use the [existing solo policy](capability.md#search-policy) with one extra-high writer at a time and one isolated Lean worker. The extended allowance is 60 calls, 3 million reported tokens and 12 hours, whichever runs out first. Reserve before each dispatch. Metering happens after each turn and can overshoot. Keep the 100,000-token progress checks, thread resets, protected verification time and stops for invalid responses, stalled progress, exhausted reserves, unknown usage, overrun, drift, failed replay and infrastructure faults. Use ChatGPT only. No alternative target, automatic retries after faults, budget renewal or paid fallback.

Give no proof sketch, hand-authored subgoals, reference proof or earlier script. Keep every failed submission. A second ephemeral thread during a reset follows the same solo policy. It receives no other writer's independently checked mathematical contribution.

## Evidence and decision

- Independently reconstruct the ledger. On an ordinary terminal result, compute whether the actual reservations, total metering or elapsed time would have exceeded the smaller profiles. These flags describe feasibility of the observed trace. They cannot predict another writer's behavior.
- Require two isolated acceptances, a separate replay of the exact bytes, a failed empty-proof control and a successful check in the original upstream declaration. If unresolved, independently replay the last checked rejection when available. Preserve any infrastructure failure.
- After a solution, remove individual top-level named facts without changing the remaining script. Test up to six candidates, longest first, stopping at two matching missing-identifier rejections. This establishes dependencies of one implementation. It says nothing about whether the theorem requires these facts or another writer could provide them.
- An early success gives a stronger solo baseline. A verified solution beyond a smaller reserve supports a new replication proposal. If the writer stalls, isolate a specific mathematical obstacle or implementation fault before spending again. A deficit in proof formatting or compute accounting cannot motivate a team comparison.
- Before a live team comparison, demonstrate that a second writer uses a checked contribution and that deleting it breaks the complete proof at the expected reference. Then use the [matched comparison requirements](autonomous-research-roadmap.md#t17t21--scientific-requirements) in the research roadmap. Neither a solo run nor an offline substitution establishes cooperation.

## Operation

The [challenge controller](../server/campaign/challenge.ts) uses the original local ledger and does not reopen the earlier pilot. The [CLI](../benchmarks/campaign/capability.ts) shares the same verification and budget loop as the solo search. In the original private checkout, run the following commands as appropriate.

```sh
node --test tests/challenge.test.ts tests/capability.test.ts tests/scaling.test.ts
npm run challenge -- status
npm run challenge -- rehearse extended
# Once only with a separate allowance for this study and its post-call metering
npm run challenge -- start extended "$MANIFEST" --live --accept-reported-metering
npm run challenge -- audit
# In a separate process with no writer credentials
npm run challenge -- replay
```

The preview, event log, receipts and proof artifacts stay in ignored local storage. Running the synthetic tests requires no private history or model access.
