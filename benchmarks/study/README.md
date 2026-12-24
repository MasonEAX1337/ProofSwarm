# Controlled diagnostics comparison

This protocol tests access to other workers’ failed proofs and Lean diagnostics. With no helper stage or intermediate successes, the adaptive allocator assigns one slot per branch per wave. The two team arms therefore isolate feedback sharing, including its context cost. Single-writer search also changes strategy and revision depth. None of these comparisons evaluates lemma reuse or establishes novelty.

Use Node 24.6+ at the repository root with the pinned Mathlib installation from [the setup guide](../../docs/mathlib.md). These commands make no model calls.

```sh
node benchmarks/study/plan.mjs --write
node benchmarks/study/check.mjs
node benchmarks/study/controls.mjs --run
node benchmarks/study/controls.mjs
```

Run the first command once on a fresh installation. It creates a manifest, sanitized prompt inputs and schedule in ignored `.data/v0.4` and refuses to replace them. The second rederives those bytes, lints the templates, simulates visibility on failures and exercises the estimator. The third runs an incomplete proof for each import in a separate offline worker. A failed import cannot count as a negative control. The last command checks existing evidence against the image, design and wrapper hashes.

## Design

Draw three distinct declarations in each combination of number theory or combinatorics and known or warmup. Reserve one additional warmup for a separate pilot. Exclude open, placeholder, reduction, replay, local and OEIS families. The seeded draw fixes assignment, not inference. Holdout refers to this project only. Inspect the scrubbed context before inference.

Run two passes of 12 matched triples. The order rotates and reverses to balance all six permutations per cell. Budget six proposals or an hour per run. One physical worker drains each frozen wave of three (one for single). Stop after a successful wave. The pilot is excluded from analysis. Review it and record a separate numerical usage ceiling before the comparison. Never start live work from CI.

For the primary comparison use adaptive minus independent verification rates. Require all 72 adjudicated outcomes including faults before estimating. Keep repetitions and policies together and draw three targets with replacement per cell. The exact 531,441 ordered resamples give a descriptive percentile interval. A gain of at least ten percentage points with a positive lower interval bound and clean integrity checks warrants replication. This small panel cannot establish equivalence.

## Live stages

After all controls, run `node benchmarks/study/simulate.mjs` to check the journal on fixtures. Review inputs and check that the owner’s delegation covers each stage under the [autonomous research policy](../../AGENTS.md#autonomous-research-authority). One delegation can cover several stages. The runner still requires a distinct approval file for each stage. Store the approval in a private `.data/v0.4/pilot.approval.json` with fields `stage` (pilot), `manifest` (SHA-256), `model` (an explicit available ID), `effort` (low, medium or high), `cli` (exact output of `codex --version`) and `tokenLimit` (a positive integer). No approval ships with this repository.

Only `node benchmarks/study/execute.mjs --live pilot` starts the pilot. Its between-call limit includes input and output tokens. A single call can overshoot. Provider errors, unknown usage, changed pins or verifier faults stop execution. Every reserved slot counts, even after interruption. Never delete or overwrite a partial journal to resume. Review it manually. `node benchmarks/study/report.mjs pilot` verifies the recorded source, prompts, ancestry, usage and positive rechecks. The hash chain catches accidental edits and is not an external signature.

The study requires a separate `study.approval.json` with stage `study` and an additional `pilotReview` equal to the approved pilot report SHA-256. Only then use the same commands with `study`. Neither stage automatically starts the next. The report refuses incomplete journals and faults without a recorded adjudication. Keep the full ledger local. For a fault, adjudicate manually under the frozen protocol before computing any complete-case sensitivity estimate.

## Checking a completed comparison

After producing the study report, run `node benchmarks/study/crosscheck.mjs`. This read-only check reconciles the report with the journal and reconstructs both the primary and matched-token contrasts from all 72 rows. It enumerates each of the 531,441 ordered resamples directly, keeping each target’s two repetitions together. This checks the estimator’s arithmetic. A second human review and fresh certificate replays are separate steps.

## Optional follow-up pilot

Keep the original pilot, results and confirmed study inputs intact. A follow-up uses the next unused family in the pilot's stratum, a separate prompt about incomplete upstream declarations, and a schema requiring a non-whitespace proof. This tests the workflow on a different problem. Changes between pilots cannot be attributed to the prompt alone. Neither pilot counts toward the study.

Prepare and simulate the new pilot offline with these commands.

```sh
node benchmarks/study/plan.mjs --write-revision
node benchmarks/study/controls.mjs --revision --run
node benchmarks/study/simulate.mjs --revision
```

Use the write command once. For existing files, `node benchmarks/study/controls.mjs --revision` recomputes the draw, packet, schedule and prompt and checks the saved negative control. The original approval cannot authorize this stage. A separate approval in `.data/v0.4/revision/revision.approval.json` must set stage `revision`, bind the new manifest hash and original pilot report hash (`pilotReview`), match the original CLI, model and effort, and specify a new token ceiling. Only then use `node benchmarks/study/execute.mjs --live revision` followed by `node benchmarks/study/report.mjs revision`. All follow-up records stay in the revision directory. This does not amend or authorize the held-out study.

## Checking a local journal

Keep the original approval, frozen files, import controls and corresponding checker code alongside the journal. The report reader reconciles the journal with those inputs. It compares the assigned model and effort with observed values where available, checks each reservation against the final slot, matches the pre-verification proposal to its source and cost, and reconciles the final counters with the approved ceilings. The last call can cross the token ceiling. Only a completed stage can produce a review report.

The offline simulation uses a separate reader entry point. Its journal cannot pass the live review path. The simulation rebuilds the entire hash chain after intentional changes to test whether contradictory records are rejected. Someone who controls all local files can change both evidence and checksums. Preserve the original files and hashes independently for a research review.

## Preparing proof files for independent review

After the stage has a complete saved report, run `node benchmarks/study/certificates.mjs pilot` with the appropriate stage name (`pilot`, `revision` or `study`). The command repeats the full journal audit and compares the saved report byte for byte. It writes a new, local directory under `.data/review` keyed by the stage and journal digest. It refuses to overwrite existing evidence.

The owner's `private-index.json` keeps the run count, verified run count, accepted slot count, distinct source count and the link from each success to its proof. An empty proof set is valid for a completed stage with zero successes. The separate `proofs/` directory contains one certificate per distinct source, named by digest. These files omit assignments and provider metadata. Review the files and obtain permission before any external sharing. No command sends them. Follow the [independent review guide](../../docs/replication.md) for replay and reconciliation.

For the optional follow-up pilot, the report breaks down malformed responses by the size of the normalized proof field. It distinguishes missing or non-string proofs and invalid JSON, empty fields, the 6,000-character limit, the 100-line limit, both limits, and other validation errors. These are size categories. More than one validation rule may apply. No malformed response text is saved, and the measurements never enter a later prompt. Earlier journals without proof dimensions cannot be classified retroactively.

## Adopting the follow-up prompt before the comparison

The default study uses the original writer and schema. If the excluded follow-up justifies a change, record the rationale before looking at any held-out outcomes. To adopt both changes together, include the SHA-256 of the completed follow-up report as `revisionReview` in the study approval, in addition to the original `pilotReview`. The same journal path is exclusive to either choice. Never run both variants on the held-out panel.

The amended protocol applies the exact follow-up instructions and nonempty proof schema to **every** proposal in all three arms. The held-out statement packets, imports, target selection, checker, arm order, budgets and analysis remain those of the original study. The writer hash in the study header records the effective instructions. The original manifest remains unchanged. The reader checks both manifests, the prompt, the schema and the link to the reviewed follow-up. Report this as a protocol amendment and disclose the selection rationale.

Use `node benchmarks/study/simulate.mjs --amended` after preparing both sets of offline controls. This checks the alternative inputs, all 432 synthetic comparison slots and rejection of a journal that changes protocols. It has no access to provider calls and does not authorize inference.

## Pausing between matched blocks

The study can stop after a whole number of additional three-policy blocks. For example, start with one block and inspect its checkpoint locally.

```sh
node benchmarks/study/execute.mjs --live study --blocks 1
node benchmarks/study/report.mjs study --checkpoint
```

Use the full `journal` digest printed by the checker to continue. For example, after setting `CHECKPOINT` to that digest, run `node benchmarks/study/execute.mjs --live study --resume "$CHECKPOINT" --blocks 3` for three more blocks. Omitting the block count schedules the remainder. Each continuation checks every previous reservation, outcome and positive replay, the cumulative usage, the Docker image, the frozen inputs and the tracked runner files against the original commit. It records the current commit and exclusively claims the checkpoint before appending. The final report records time between invocations separately as `idleMs` when positive.

A checkpoint is for operational checks only. It cannot produce an interim effect estimate. Keep the full assignment and stopping rules fixed. A partial wave, crash, failed replay or usage stop is never a clean checkpoint. Preserve the journal and any claim file for review. Do not restart from an earlier prefix.

## Understanding failures and repeats

After saving a complete report, run `node benchmarks/study/diagnostics.mjs pilot`, substituting the stage name as appropriate. This supplemental analysis rechecks the journal and report, then writes aggregate counts and tokens to a new private file. It cannot analyze a checkpoint. It leaves the primary estimate unchanged.

Each call gets one category. Rejections are grouped by the axiom check or first Lean error, so a secondary error may be missed. A Lean heartbeat limit is distinct from a worker timeout. The original pilot cannot distinguish an empty proof from an oversized proof. Counts of accepted proposals can exceed solved runs when a wave produces multiple successes.

Each repeated source hash counts once within its run. First count matches to any proposal in the assigned history. Otherwise count matches in the same wave, then matches only to an earlier private branch. A history entry can be truncated in the actual prompt. These categories distinguish opportunities to learn from failures, but they cannot show whether a writer read or used a diagnostic.

## Adjudicating a checker memory kill

A confirmed out-of-memory kill in the official worker is a fault. Preserve the entire journal, every reservation and the matching Docker events. Keep the original resource limits. Never rerun the proposal. This procedure only covers an explicitly reviewed study row whose metered, saved proposal reached the checker, produced an exit-137 fault, and has a complete outcome with every remaining slot marked unspent. Any accepted goal earlier in the wave still requires its replay. Missing usage, missing outcomes, provider failures, unknown kills and replay faults do not qualify.

Before Docker's recent event history expires, identify the exact worker and time window and save its event sequence in a separate private file. For example, with the corresponding shell variables set, use a fresh output path.

```sh
docker events --since "$START" --until "$END" --filter type=container --filter container="$WORKER" \
  --format '{{.TimeNano}} {{.Action}} {{.Actor.Attributes.name}} {{.Actor.Attributes.image}} {{.Actor.Attributes.exitCode}}' > "$EVENTS"
node benchmarks/study/report.mjs study --interrupted
```

Check the printed digest against the preserved journal. Review the worker identity, timing, assignment, metering and evidence manually. Check that a known incomplete import control still behaves as expected in a fresh worker. Only after adjudication, use the full interrupted journal digest as `DIGEST` and run the following command once.

```sh
node benchmarks/study/execute.mjs --live study --after-oom "$DIGEST" --evidence "$EVENTS" --blocks 1
```

The command checks the evidence, records the decision and current revision, and moves to the next scheduled row. It never turns the fault into a clean checkpoint. A partially completed triple counts toward the requested block count. The first application permits an explicit change to the review tools and continuation logic while checking that the live execution loop and proof generation, checker, assignment and estimator inputs remain fixed. Subsequent clean checkpoints require the reviewed runner files.

The primary estimate retains the faulty run, scoring zero absent an accepted goal. The sensitivity estimate removes the entire affected triple. The report separates reserved, charged and unspent slots. Unknown usage cannot be treated as zero. A positive result with any checker fault requires disclosure and further review even if the numerical threshold passes. Exercise the interrupted path on fixtures with `node benchmarks/study/simulate.mjs --amended --oom`.

## Discarded provider events

An unexpected event stops inference. The provider adapter rejects the whole answer before returning a proof or usage. The generic exception alone cannot identify a specific tool invocation, provider error or reroute. Preserve the terminal outcome and entire journal. Do not retry the call, send its answer to Lean, or assume zero cost.

If manual review cannot recover usage, the original numerical ceiling cannot be certified. Keep that limitation explicit. Any continuation needs a separately authorized numerical limit for the remaining rows and must be disclosed in the analysis. After reviewing `node benchmarks/study/report.mjs study --interrupted`, supply the exact journal digest and the **additional** reported-token allowance. This path accepts only a complete fault outcome with the original reservation, known start and end times, and the precise adapter rejection with no response, proposal or usage fields.

```sh
node benchmarks/study/execute.mjs --live study --after-discard "$DIGEST" --remaining-tokens "$ADDITIONAL" --blocks 1
```

The runner adds the new allowance to previously reported usage and rejects a combined metered ceiling above the prior one. Interim `allowance.spent` tracks reported usage only. As before, the guard runs between calls. Additional interruptions require fresh review. The report preserves the unknown call in the attempt and fault counts, sets total consumption and affected per-success costs to null, and lists known usage separately. The sensitivity analysis drops whole affected triples. Check both fault paths together with `node benchmarks/study/simulate.mjs --amended --oom --discard`. Never interpret a missing token count as proof of adherence to the initial ceiling.
