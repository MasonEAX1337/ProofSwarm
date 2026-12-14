# Phase 10 · Repair or try a fresh problem?

Spend one discretionary medium turn where it is most likely to add a verified theorem. A failed proof with a short diagnostic may be fixable. It is still a poor investment if a fresh problem is more promising. This is an offline development screen. Previously inspected outcomes cannot independently validate a policy.

[Wang et al.](https://arxiv.org/abs/2602.02990) motivate using compiler feedback for Lean repair. [Bilal et al.](https://arxiv.org/abs/2602.01070) study verifier-guided compute allocation. We ask a different experimental question about buying one more turn across a finite portfolio. We can compare exact observed alternatives because the [Phase 9 audit](adaptive-repairs.md) bought every eligible repair and all fresh opportunities. No model calls are needed for this screen.

## Inputs fixed before scoring

Reproduce the original Phase 7, 8 and 9 reports from their journals. Check model, effort, response schema, verifier and machine pins, distinct families and statements. Use only checked initial rejections with a complete route for the diagnostic models. Withhold partial and missing routes from repair selection. Retain every offered problem when measuring solves. Use only the recorded initial Lean error log as diagnostic input. No proof text, target identity, note, later feedback, future token use or repair result enters the scorer.

1. **Transfer model.** Fit the existing fixed-penalty ridge logistic model to the disjoint Putnam families of Phases 7 and 8. Use only same-writer medium repairs with actual Lean verdicts, with at least ten positive and ten negative families. Quarantine missing or censored repairs. Include log length in characters after the checker's 4,000-character cap, transformed by log(1 + length), the number of displayed goal markers capped at three, and an indicator for unknown names or type mismatches. Use only structural features. Withhold out-of-range scores. Transfer the fitted odds relative to the Putnam training odds, multiplied by the target training fold's smoothed complete-repair odds. This assumes a transferable signal, which can fail across subject areas.
2. **Simple alternative.** Split diagnostics at the median visible log length from the same Putnam development set. Within the ProofNet training fold, shrink each half's observed repair rate toward its overall complete-repair rate with four pseudo-observations. Abstain for an empty cell. This tests whether coarse error size alone justifies the complexity of a second turn.
3. **Opportunity cost.** Estimate the value of a new attempt from all first attempts in the other ProofNet portfolios. For both domain rates use add-one smoothing, (wins + 1) / (offers + 2). A first attempt without verification still consumes its turn. Reject missing repair observations. Unsupported or tied scores favor a new target. Never expose these internal scores as calibrated probabilities.

## Offline test

Hold out each entire 18-family ProofNet portfolio in turn. Learn domain rates and the simple alternative's cells from the other portfolios only. Reuse the two mandatory six-problem batches, original ordered six fresh offers and actual per-call charges. Choose eligible repairs in each batch by decreasing score strictly above fresh value, breaking ties in assigned order. Spend at most the balance of six discretionary turns. Commit repair choices before seeing their outcomes and fresh positions before seeing fresh answers. Any remaining balance buys the original fresh prefix. A verification counts once per family. Include all initial attempts, failures and both Lean checks where required.

Compare with all Phase 9 policies. Match calls and original caps, then match the smallest realized token and active-time totals across the alternatives by stopping at the first unaffordable turn in chronological order. In a separate sensitivity check, average over all orders of each portfolio's six fresh cases while keeping each policy's repair decisions fixed. Compare mean squared error (Brier score) on complete-route eligible repairs against the corresponding training-fold rate. Charge abstentions the baseline prediction. Counts and paired bootstrap intervals use entire portfolios. This small, overlapping cross-validation design gives descriptive uncertainty only.

## Decision fixed before scoring

A candidate merits a **new bounded trial** only if all the following hold.

- At least 80% of complete-route eligible repairs receive supported scores, with at least four changed choices against fresh-only and four against Phase 9 flexible allocation.
- At equal calls, at least two additional distinct proofs over fresh-only, a positive lead over every other Phase 9 policy and gains versus fresh-only in at least two portfolios. One lucky portfolio cannot carry the decision.
- The model beats the training-fold repair rate on Brier score. Its advantage over fresh-only stays positive under both joint matched spend and the order-averaged sensitivity check.

These are screening thresholds for a separate validation decision. They are deliberately below the deployment standard. If both candidates pass, prefer the simple one unless transfer adds another verified target. If neither passes, retire this specification, preserve the untouched reserve and do not tune the features or cutoff against these same outcomes. No automatic dispatch, paid fallback, numerical forecasts or production promotion. A new trial requires its own sealed plan, at most three active writers and the unchanged verification and spending safeguards. G2–G4 remain in force.
