# Specialist search

This opt-in research runner is separate from the [fixed-wave diagnostics experiment](../study/README.md). It takes serial decisions, with one invocation charged to the common budget for each plan, exploration, proof, repair or synthesis attempt. Each arm starts cold unless a named library is explicitly requested.

| Arm | Feedback | Intermediate tasks | Allocation |
| --- | --- | --- | --- |
| single | Own | None | One writer |
| independent | Own | None | Three branches in rotation |
| diagnostics | All failures | None | Three branches in rotation |
| collaborative | All failures and checked helpers | Graph | Three branches in rotation |
| adaptive | All failures and checked helpers | Graph | UCB1 with intermediate rewards |

Use the same settings and budgets within each matched set. The collaborative versus diagnostics comparison jointly changes planning, role prompts and helper access. The adaptive versus collaborative comparison changes only branch selection. For a memory comparison, freeze a training-only library and copy it separately for every evaluation run. Do not let a paired arm or a prior repetition write to another arm's store.

## Running a single authorized arm

After reviewing a direct pinned Mathlib declaration and preparing a solution-free prefix, create a private JSON file under `.data/team/<name>.json`. Use a unique lower-case name with letters, digits or hyphens. Set these fields.

| Field | Value |
| --- | --- |
| name, problem, arm | File stem, pinned non-reference catalogue ID, and one arm above |
| definitions | Reviewed definitions and notation only |
| model, effort | An explicit available ChatGPT model and low, medium or high |
| minutes, budget, tokenLimit | Positive integers, with at least three proposals in graph arms |
| memory | Optional local SQLite store name for a graph arm |

Use `node benchmarks/team/run.ts --live <name>` for this protocol. It requires ChatGPT, checks the worker image and CLI, and refuses to replace a journal. The ceiling is checked between calls and can overshoot on the final call. Keep the journal and SQLite database local. No command schedules another run.

The separate [guarded specialist path](../../docs/predictive-search.md#opt-in-specialist-path) uses `--forecast-live` with a fresh standalone assignment. It also spends ChatGPT usage, writes a separate ledger and cannot participate in a frozen panel.

The planner returns a bounded directed acyclic graph. The prompt and response schema both reserve a proposal for final synthesis and limit planned steps to the remaining helper capacity. A six-proposal run can ask for at most four new steps. Repairs can reduce the number of steps actually tried. A step can run only when each listed prerequisite has a receipt. A failed step gets at most one repair and a final slot stays available. Helpers are closed Lean propositions on a pinned direct import. The internal checker rebuilds dependencies, checks their use in the elaborated proof, and checks the named axiom report. Only verified facts reach the synthesizer. The complete certificate includes each helper as a local proof and must pass the unmodified upstream checker. The worker never installs a lemma as an axiom. The combined tactic body has the same limit of 100 lines and 6,000 characters as an ordinary proof. An oversized combination consumes one proposal and leaves a diagnostic for any remaining repair attempt.

Intermediate credit is provisional. A newly verified step earns 2 once. A duplicate costs 1, a failed or malformed proposal earns 0, and final acceptance earns 10. Removing a helper and its dependent subtree must cause an explicit unknown-name error before its author receives 3 additional points. This measures dependence of this script, not mathematical necessity. Final and reuse credits are reported after success and cannot change a run that has already stopped. Syntactic filters limit obvious trivial claims but cannot rule out semantically trivial ones.

The optional store indexes receipts by module, checker, worker and toolchain. It ranks matches by statement overlap and observed reuse, then rechecks the full dependency closure in fresh workers before use. A local receipt is evidence to replay, never authority to bypass the checker.

For an offline integration check use `node verifier/official/helpers.ts` after Mathlib setup. It uses a known power-series reference and an isolated temporary library. After the store is closed and reopened, the test retrieves facts from the definition of the series, rechecks their shared dependencies once and uses them to prove the first coefficient instead of the constant term. Both certificates undergo deletion tests. It does not demonstrate a research gain or a new result.

## Review and reproduction

`node benchmarks/team/review.ts prepare <name>` exports just the accepted proof, problem ID, pins and source hash to the ignored `.data/review` directory. It requires a completed run, one accepted goal and a matching guarded receipt. Review the certificate before sharing. Names of providers and arms are omitted. Proof style can still reveal clues about the method.

An evaluator with the pinned dependencies can run `node benchmarks/team/review.ts recheck <certificate-path>` from a clean checkout. This validates the wrapper, runs the offline official worker again and writes a separate verdict with the checker environment and certificate hash. Do not treat an author's own replay as independent evaluation. External reviewers should report the revision, exact hash, environment, outcome and any prior exposure. Separately review the mathematical interpretation, prior results and whether the contribution is genuinely new. No command publishes a proof or contacts an evaluator.

## Frozen memory comparisons

A writable `memory` name is for training or exploratory work. Keep all evaluation IDs out of training. Freeze the library once before evaluation with `node benchmarks/team/memory.ts freeze <training-name> <snapshot-name>`. This uses the SQLite backup API to include committed records still in the write-ahead log. It refuses to overwrite an existing snapshot.

For each warm arm include the printed object as `snapshot` in its local JSON file and list **all** evaluation problem IDs in `panel`, including this arm's problem. Omit `memory`. The runner checks the snapshot digest and refuses any overlap with recorded lemma origins or prior applications. It gives each run an exclusive working copy and rechecks every retrieved dependency. For the cold arm omit all three fields. Use the same problem, definitions, model, effort, budget, token limit and search policy. Record wall time including retrieval and verification.

The panel reader checks the snapshot again, even for warm rows that retrieved nothing. It matches every restored fact to its saved module, origin, proof, dependencies and receipt in the frozen database. This checks membership independently of the writable evaluation copy. It does not prove that the ranking algorithm retrieved every useful fact. Keep the standalone frozen file intact and separate from any working SQLite databases.

A match by module is allowed because related statements often share useful facts. Review source families and definitions separately for equivalent or near-duplicate statements. The ID check alone cannot detect semantic duplication or prior exposure in model training.

## Matched analysis

Write a private `.data/team/<name>.panel.json` before looking at outcomes. Include the same name, model, effort, minutes, budget and per-run tokenLimit used for single runs, a nonempty seed and an array named `targets` of distinct objects with problem and definitions. Use at least four proposals per arm so that the adaptive policy can make a decision after visiting all three branches. Every target must be pinned and excluded from prior evaluations. Review any overlap between families separately.

Run `node benchmarks/team/panel.ts plan <name>` to freeze the order. It makes no calls and creates no approvals. The default design uses five arms. Supplying a frozen `snapshot` instead selects the two-condition memory comparison, with adaptive scheduling on both sides. The seed fixes the target order within each of two passes. Rotate conditions by target, then reverse each matched order on the second pass. Five-arm position counts balance exactly for panels with a multiple of five targets.

The local `.order.json` lists the exact config for each successive run. Only execute authorized rows, in order, using the single-run commands above. Prepare and recheck each distinct successful certificate. Keep every attempt and outcome, including failures. The panel audit requires a common environment, complete metering, the assigned branch, the allowed history, terminal outcomes and matching proof replay receipts. Interrupted runs need review before analysis. Never discard incomplete rows to obtain an estimate.

Use `node benchmarks/team/panel.ts audit <name>` for a complete panel. The local `.analysis.json` gives rates, costs, wall times, invalid attempts, duplicate proposals, checked helpers and reuse counts. Each contrast averages paired binary differences within target over the two passes. Its descriptive percentile interval uses 10,000 draws of whole targets with replacement, keeping every condition and both repetitions together. The primary contrasts are adaptive versus collaborative and warm versus cold in their respective designs. Other contrasts are exploratory. This distinct serial experiment does not add observations to the v0.4 study.

The panel audit reconstructs each prompt from the preceding decisions, including role, private history, checked dependencies, strategy and remaining helper capacity. It checks the trial's initial score before allocating the next branch. Only after the final trial does it reconcile bonuses against the hashes and missing-name diagnostics of reduced certificates. Use the same runner revision to audit a panel.

Each row reports proposals per branch and the number of selections that differed from round-robin order. A blocked step is an unfinished plan node with an unmet prerequisite when search stopped. Restored helpers count facts that passed fresh checks before planning. Required snapshot helpers are the subset whose deletion broke the accepted final script. These counts distinguish retrieval, checked progress and script dependence. The audit checks internal consistency and does not authenticate the provider or replace independent proof replay.

The panel reader checks cached input and output against each total and compares the model and reasoning setting with the request wherever the CLI supplied them. The counts of calls reporting each setting accompany the totals. Missing identifiers are unknown. Keep cached input in the total exactly once. Model time measures elapsed time between reserving a slot and recording its answer, including provider startup and guard checks. Wall time also includes memory retrieval and checking. Offline certificate replay happens after the run.

## Screening later targets

With the pinned index and both offline pilot designs in place, generate a separate candidate list. No pilot outcomes, provider settings or approvals are needed. All commands here run offline after setup.

```sh
node benchmarks/team/candidates.mjs --save
node benchmarks/team/candidates.mjs --check
node benchmarks/team/splits.mjs --panel --run
node benchmarks/team/splits.mjs --panel
```

Use the first command once. The second rederives the private file byte for byte. The last two run and verify negative controls for every scheduling, training and evaluation declaration. For simple conjunctions and equivalences they ask Lean to match both proposed types to the pinned target, leaving exactly two open goals. The remaining targets each get a single open goal using `skip`. A type error, missing declaration, failed statement guard, unexpected goal count or accepted proof fails the control.

Remove `--panel` to check just the splits. Use `--next` in place of `--run` to execute one missing control, then inspect progress before continuing. With neither option the command only verifies existing evidence against the candidate file, source, graph and image. Control journals in `.data/team` remain separate from the live study. The split serves as a feasibility check only. Each graph arm still pays for its own plan.

The seed `ProofSwarm-specialists-01` ranks catalogue entries classified Known with at most 450 characters of statement and 2,500 of screened definitions. It inherits the diagnostics study exclusions and removes that entire panel, both pilots, and the WrittenOnTheWallII exercise family. Use three number theory and two combinatorics declarations for scheduling. Prefer up to two simple splits per domain, then fill from the seeded order. This selection deliberately favors some decomposable statements and limits generalization.

For memory, reserve two other families per domain. Pair one training declaration with a distinct evaluation declaration in each module. The resulting 13 statements span nine families. Review names, notation and possible logical equivalences before use. An index label gives no guarantee about formal difficulty, whether an informal result has a Lean proof or what an underlying model has seen.

The candidate file has no approved budget and does not start a comparison. At six proposals per run, the five-arm design would allow 300 calls across 50 runs. A separate memory design would allow 96 calls across 16 evaluation runs, plus any separately budgeted training. Freeze the library before either memory condition sees evaluation data. Retain modules with no retrieved hits to avoid conditioning the comparison on favorable matches.

## Running one matched block

A block is one target and one repetition across all conditions in the assigned order. The block driver is optional. It replaces manually copying configurations into the single-run driver. After planning a panel, review the order, settings, target controls and expected usage. From a clean runner commit, freeze its CLI version, Docker image, commit and panel file hashes with `node benchmarks/team/block.ts freeze <name>`. Freezing never calls a model and creates an exclusive local execution record.

Use `node benchmarks/team/block.ts --live <name> 1` for just the first authorized block. Specify the next one-based number for each later invocation. A scheduling block contains five serial runs and a memory block contains two. The command requires the original worker and checks all earlier journals before starting. It rejects gaps and partial or preexisting assignments, writes each configuration exclusively, and audits each completed row before moving to the next. Each distinct accepted source gets a blinded local certificate and a fresh replay. The runner accepts an existing matching replay in the same environment for a repeated proof. This local check still needs independent review.

A fault or interruption stops the block. Preserve all files and review partial results instead of repeating a slot. Complete the planned panel before running the panel analysis. No command starts a second block.

## Auditing the paired training set

For the screened memory pairs, prepare a private `<name>.design.json` in `.data/team` before training. Set `candidates` to the SHA-256 of the candidate file, `snapshotName` to a fresh snapshot name, `training` to the array of single-run adaptive configurations with one shared writable store, and `evaluation` to a panel specification without a snapshot. Use candidate file order, identical settings and the reviewed definitions for each pair. Begin with no training store. Each training target must use a different module, paired with a distinct evaluation declaration from that module.

1. Run `node benchmarks/team/training.ts check <name>` to validate the design offline. Run each training configuration in order with the single-run driver. Prepare and replay any accepted proofs.
2. Run `node benchmarks/team/training.ts audit <name>`. This verifies the journals and compares the complete set of saved facts and application records against the actual trials, including unsuccessful applications. The training report is separate from evaluation. An empty library is a reportable training result. It provides no learned treatment to test.
3. For a nonempty reviewed library, run `node benchmarks/team/training.ts freeze <name>`. This repeats the audit, checks the training report byte for byte, creates the snapshot, checks its contents again, and adds only the snapshot binding to the prespecified evaluation. Use the resulting panel file with the planning and block commands above.

For each warm run the audit recomputes the ordered selection against a clean copy of the frozen training snapshot. It rejects missing, extra or reordered helpers and preserves genuine misses. New journals record the time from run start through retrieval and dependency verification in milliseconds. This is included in wall time. The same timing on training runs measures their initial lookup.

The audit checks consistency across local files. Independent review still requires preserving the files and their digests separately.

### Reviewing a discarded response

An unexpected CLI event halts the run. The terminal fault records only a fixed category and any valid token breakdown from a single completed turn. An unexpected item alone does not establish that a tool ran. The rejected answer and provider logs are discarded. A missing or ambiguous meter has `missingUsage` set to true and the token count then covers known calls only. Keep the run interrupted for review. Never infer a zero cost or repeat a reserved proposal.

### Which statement the prover sees

New runs record prompt version `focused-1`. A helper prover or repairer receives just its current closed statement, the task key, the reviewed context, the available dependency symbols and the shared history. The final writer receives the original goal. History keys name tasks and cannot be used as Lean identifiers. The proposal limit and feedback permissions are unchanged. The audit can reconstruct older prompts for existing journals and refuses mixed prompt versions within a panel. Freeze the worker before starting the panel. Any follow-up after a prompt change needs a separate design and separate results.

### Where the budget went

After the panel audit, use `node benchmarks/team/breakdown.ts <name>` to reconstruct the assigned runs, compare the audit byte for byte and split proposals and tokens among planning, helpers and final proofs. Each group reports invalid responses, duplicates, Repairer slots, Lean checks and successes. A valid plan contributes no Lean check. A final check after a new helper means that the fact was available. Only a successful deletion control can establish that the final script relied on it.

### Separate memory follow-up

A new training sample after a failed exercise must have its own design and result. The optional second draw removes all modules, top-level families and normalized statements from the initial shortlist, including unused evaluation targets. It keeps the original ordering rule and reserves the scheduling draws. Only the four new memory pairs require controls.

```sh
node benchmarks/team/candidates.mjs --save --follow-up
node benchmarks/team/candidates.mjs --check --follow-up
node benchmarks/team/splits.mjs --follow-up --run
node benchmarks/team/splits.mjs --follow-up
```

The first command writes an exclusive `memory-02.candidates.json`. The checks use a separate control journal. Review both members of each pair and keep any overlaps explicit. The training commands use `<name>.candidates.json` when present, otherwise the original candidate file. The design binds its exact digest. Choose fresh database, configuration and snapshot names. Never retrain on a declared holdout or merge results across protocols.

### Check that memory can change a prompt

Before spending evaluation calls, run `node benchmarks/team/preflight.ts <name>`. This reads the frozen snapshot and computes the exact ordered retrieval for every assigned target using the reviewed definitions. Exit code 2 indicates zero hits across the entire panel. A nonempty training store can still return nothing if there is no vocabulary overlap. The block runner now checks this before freezing or starting a memory block. When at least one target has hits, retain every target, including all misses.

The default still requires overlap. Use `--preview-module` to inspect a possible follow-up offline without changing the assignment or invoking a model. For a new design only, `"moduleFallback": true` at the top level of the training specification permits facts from the same pinned module when the entire lexical search misses. It preserves positive lexical results and the same cap, ranking and dependency checks. The freeze command binds the option to the snapshot descriptor. A preview measures availability. Only actual held-out comparisons can measure decision quality or improvement in final proofs. Do not introduce the option partway through a panel.
