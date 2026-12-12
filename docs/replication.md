# Reviewing a ProofSwarm experiment

Treat three questions separately. Did Lean accept the exact statement? Did a policy improve verification under a fixed budget? Is the mathematical result or search method new? Each requires different evidence.

## What earlier work establishes

This is a targeted review of related approaches. The links point to the authors' papers. Models, training methods and benchmarks vary, so these results supply no baseline rate for ProofSwarm.

| Question | Relevant work | What the comparison can establish |
| --- | --- | --- |
| Does sharing failures help? | Li and Li studied failed proofs and diagnostic quality separately. In their experiments, conditioning on a failed attempt could reduce success even when correct diagnostics helped recovery. [Repair, Retry, and the Cost of Hindsight](https://arxiv.org/abs/2610.22698) | The frozen team comparison varies access to other branches' failed scripts **and** diagnostics. Both arms get their own feedback. It cannot identify the effect of diagnostics alone. Report the extra context cost and the matched-token analysis alongside attempt counts. |
| Does decomposition help? | [DeepSeek-Prover-V2](https://arxiv.org/abs/2504.21801) used recursive subgoal proofs to construct training data. [Maestro](https://arxiv.org/abs/2610.25920) describes coordinating Lean provers and revising the plan when a subgoal fails. | ProofSwarm spends a proposal on a bounded graph and has limited repairs. Comparing collaborative search with diagnostics changes roles and helper access together. Record invalid plans, failed prerequisites and blocked nodes even on unsolved runs. |
| Does adaptive allocation help? | [Rögnvaldsson and colleagues](https://arxiv.org/abs/2606.04883) investigated learning when to continue a Lean attempt or change the decomposition using failure and cost signals. | Compare adaptive allocation with rotation under identical graph rules. Report how often the assigned branch actually changed. Credit after a successful final proof cannot explain earlier decisions. Keep the primary endpoint at the run level. |
| Does a persistent library help? | [LEGO-Prover](https://arxiv.org/abs/2310.00656) grew a library of verified lemmas. [OProver](https://arxiv.org/abs/2605.17283) combined proof retrieval, compiler feedback and training. | Compare the same fixed model and policy with and without a frozen library. Retain every no-hit run. Report retrieved, reverified and deletion-dependent facts separately, along with the time spent checking them. |

These precedents rule out a broad claim that ProofSwarm originated proof decomposition, coordination, verifier feedback or lemma libraries. A defensible contribution would identify a specific protocol, implementation or measurement and provide reproducible evidence for it.

## Before opening results

1. Record the exact repository revision, checker and dependency pins, Docker image, proposal and token limits, model settings and the stage's frozen assignment. Record pre-existing exposure to the targets or solutions. Preserve original files and digests separately.
2. Check the full set of assigned targets for duplicates and equivalent formulations across demonstrations, pilots, training and evaluation. Identify anything selected after seeing an outcome. Related targets in one module are intentional for transfer. They weaken any claim of broad generalization.
3. Keep stage identifiers, policy assignments, journals and failures private. A technical evaluator should receive only owner-approved material. The proof can still hint at the method. Record any loss of blinding.

## Checking a certificate

Prepare a clean checkout at the recorded revision with [the pinned dependencies](mathlib.md#run-the-checker). Read the certificate before invoking the checker. Use the isolated replay command from the repository root.

```sh
node benchmarks/team/review.ts recheck /path/to/certificate.json
```

Record the file digest, Lean source digest, target, import, checker revision, environment, outcome and exact failure reason if any. The command writes an exclusive receipt under `.data/review`. A changed file, a setup failure and a rejected proof have different meanings. Keep all results. A second run by the original author is a repeatability check. For independent replication, document who ran the check separately and their prior involvement.

Read the upstream declaration, namespace, hypotheses, local notation and definitions. Compare them to the mathematical claim. Check that the target is the original problem or identify the precise reduction step. Look for existing proofs and priority claims in the pinned sources, their references and later literature. Record the search scope and any unresolved attribution questions. A missing Lean body can represent familiar mathematics.

## Reconciling outcomes

After recording the blinded verdicts, reconcile each certificate digest with the owner's private index. A source can occur in several positions. Count each verified run once even if several candidates passed, and retain repeated runs for the paired analysis. Check that the numbers of planned, started, completed, faulty and unstarted runs reconcile. Preserve incomplete journals for manual adjudication. Never convert a missing run to a failure to fill a table.

Use the [diagnostics report](../benchmarks/study/README.md) for its three policies and the [specialist audit](../benchmarks/team/README.md#matched-analysis) for the distinct serial designs. Reproduce the estimates and uncertainty from all assigned repetitions. Report absolute rates, paired differences, exclusions, actual tokens, elapsed time and verifier costs. Keep thresholds, matched-token analyses and exploratory contrasts as originally specified. A reviewer should disclose any differences between the reproduction and original results, including cases where the available data cannot settle the claim.

For a completed diagnostics stage with a saved report and certificate directory, the owner can check the returned replay files locally. Substitute the relevant stage name and the directory containing the reviewer's `*.recheck.json` files.

```sh
node benchmarks/review/reconcile.mjs study /path/to/replay-files
```

The command repeats the journal audit, rebuilds the private index, and checks the exact set of certificate files. It validates the source and certificate digests, target, checker pins, statement guard and axiom report for each matching replay. One source can cover several accepted attempts. One run can have multiple accepted sources. The summary reports all three counts separately. A missing replay produces an incomplete list and exit status 2. A contradiction fails the check. A stage with no accepted proof is labeled explicitly and earns no replay credit. The reader cannot determine who performed a replay or establish independence. Retain the reviewer's notes and any failed replay logs alongside these counts.

## Reviewing a complete set

For a completed stage, the owner can package the exclusive `proofs` subdirectory produced by the study certificate command. Use only that subdirectory. The packer rejects unexpected files, duplicate sources and metadata outside the certificate schema. It sorts by source digest and writes one file under `.data/review`. Never include the private index or journal. Keep the SHA-256 separately. The digest checks integrity and does not authenticate the author.

```sh
node benchmarks/review/batch.ts pack /path/to/proofs
```

The reviewer can check the entire file before starting any workers. Use a clean checkout, the [pinned environment](mathlib.md#run-the-checker), an approved local copy of the batch and the expected digest from the owner. Inspect the target statements and source first.

```sh
node benchmarks/review/batch.ts inspect "$BATCH" "$DIGEST"
node benchmarks/review/batch.ts recheck "$BATCH" "$DIGEST"
```

The explicit recheck command runs one isolated verification per distinct source with no inference or network access inside the workers. It checks the runner revision, image and pins, saves receipts in `.data/review/rechecks-<digest>` and records progress in `replay.jsonl`. An interrupted run remains in place. A missing end event means the batch did not complete. An existing output directory cannot be replaced. Preserve the original journal and investigate any interruption before a fresh review.

For owner reconciliation, use the directory of receipts with the command above. One verified certificate might cover several credited slots. No part of this procedure contacts another person, establishes their independence or checks for novelty. A reviewer must record their own involvement, methodological assessment and conclusions separately.
