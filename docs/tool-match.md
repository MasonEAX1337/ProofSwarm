# Can a director beat a persistent solo solver with the same tools?

The director can now write a Python program, inspect the numerical result, revise the search and decide whether a Lean attempt is worthwhile. The same controller runs a persistent single solver and two independent solvers. The primary comparison is director versus solo. The independent pair measures what parallel attempts alone can achieve.

## What happens on a turn

[The campaign controller](../server/campaign/director.ts) reserves and meters each wave before [the search policy](../server/campaign/tool-search.ts) acts on its responses. Set `Plan.tools` to `director`, `solo` or `parallel` with a single fresh target and phase-aware sessions. The program worker is available only through the explicit program action. Older protocols retain their original schemas.

Every solver can return a program, submit the original proof, give a conditional decomposition, prove a missing lemma or stop. A director can also commission up to three fresh one-turn specialists. It chooses which cards to share. Concurrent assignments see the same pre-wave state. A program alone never commissions a writer. A director may finish a proof itself. Record that separately from cooperation.

The [worker](../server/campaign/program.ts) runs each program via stdin in a disposable, pinned Python 3.12 Linux container with no mounts or external network, a read-only root, an unprivileged user and no added capabilities. Limits include 8,192 source bytes, one CPU, 12 CPU seconds with a hard limit of 14, 256 MiB and 25 seconds on the Docker client. Only bounded arrays of safe integers or a fixed outcome reach the solver. An empty array reports a search miss. Format, resource and execution failures remain distinct from a miss. A worker or cleanup failure halts the study.

Numerical observations carry no proof credit. Record source, worker, elapsed time and result. Reconstruct the controller from the ledger without executing any code, then rerun successful numerical outputs and empty results in fresh containers at assignment close. A mismatch stops new dispatch. No generated program runs on the host.

## Frozen comparison 01

The [panel](../benchmarks/campaign/tool-panel.ts) uses previously unassigned **known** development results. We chose them by hand to cover a finite construction, a proposed characterization and a general bound. Catalogue scores describe selection, not expected solve rates. Screen the pinned inventory and ledger aliases for prior exposure. No reference answers, clues, supplied search code or other arms’ outputs enter a prompt. Model training exposure is unknown.

| Statement | Catalogue difficulty | Execution order |
| --- | ---: | --- |
| Erdős 939, six distinct positive 8-full integers with gcd one and 8-full sum | 32 | Director, solo, parallel |
| OEIS A261876, conjecture 2 about four-square representations | 42 | Solo, parallel, director |
| Erdős 889, the bound on v₀ outside eight exceptions | 31 | Parallel, director, solo |

Run assignments serially. Each starts with an empty history. Solo and the director retain their own session. The independent pair has two persistent sessions with separate cards, drafts, programs and diagnostics. Both charge one shared budget. A stopped lane stays retired. Process simultaneous replies in their reserved order through one verifier. Settle the whole wave even if the first answer wins.

All arms use ChatGPT-authenticated Codex, gpt-6-astra at extra-high reasoning, the same program and proof interfaces, a pinned Mathlib name index and equivalent Lean feedback. Each assignment gets at most eight calls including coordination, 520,000 reported tokens and two elapsed hours. Reserve 65,000 tokens per call, 410 seconds per possible verification step and time for generation and cleanup. Meter after each wave, so the final wave can overshoot. Preserve all charges. Reasoning is part of output. No paid fallback, retries of failed sessions, transfers or substitutions.

Stop an assignment on verified success, voluntary stop or insufficient reserve. Stop the study on unknown usage, overrun, identity drift, failed integrity checks or zero executed programs across the first three assignments. A stop request prevents further waves. An opened ledger cannot be restarted. Apply the [autonomous research policy](../AGENTS.md#autonomous-research-authority) to the full study and any permitted continuation. A sealed preview alone grants no live allowance.

## Run and review

Use the original private history, [official workers](mathlib.md#run-the-checker), local pinned Python image and the existing Mathlib index. Rehearsal needs a clean checkout. It checks each exact type against the imported declaration, expects a blank script and routine automation to fail, runs a synthetic numerical control and seals the current revision, images, model, inputs and history. Rehearsal sends zero model requests.

```sh
node --test tests/tool-search.test.ts tests/tool-match.test.ts tests/program.test.ts
REQUIRE_PROGRAM_WORKER=1 node --test tests/program.test.ts
npm run tool-match -- status
npm run tool-match -- rehearse 3
# Check the exact seal, delegated scope and unused budget first
npm run tool-match -- start 3 MANIFEST
npm run tool-match -- stop
npm run tool-match -- audit
```

For a one-problem allowance use 1 in both commands. Both scopes share the same study and single-use keys. Keep all assignments, logs, generated sources, manifests and reports private under `.data`. The CLI stores the comparison in `.data/campaigns/tool-match-01/live/comparison.json` after complete matched blocks.

Count only exact original statements accepted in fresh workers, confirmed by separate-process replay of the archived bytes and a failing proof deletion. For assembled proofs require term inspection and independent deletion of each necessary lemma. Count formal cooperation only when the required contributions came from distinct sessions. Inspect the program, output, subsequent action and final proof before attributing a useful mathematical discovery to a search. Mere execution is insufficient.

Report paired wins, losses, joint solutions and joint misses against solo, plus the independent pair's outcomes. Include every assignment in costs, even failures. Report calls, charged and cached tokens, reasoning, program and verifier time, and elapsed time separately. Compare speed and tokens to solution on shared successes. Keep post-run audit work separate. Never score missing assignments as losses. Three hand-selected cases can guide replication but cannot establish a general advantage or mathematical novelty.

## Remaining balances after a helper interruption

Keep the original comparison sealed. A permitted continuation uses only the reconciled balance within the existing delegation. It authenticates the original manifest and the four journal heads, checks the first three scores by controller replay and excludes only those exact journal rows from the exposure scan. The original target families, definitions, order, images, model, name index and limits are fixed. Rehearse the new revision and run all nine Lean controls again.

The interrupted solo solver uses a fresh ephemeral session with its own two numerical observations, conditional draft and unverified lemma attempt. It keeps its card numbers and counts as one solver. Deduct every original call and token and round the elapsed debit up to the next second. The five untouched assignments retain their original limits and empty histories. Early wins never replenish another budget. The first-problem program-use gate has already passed. All other stop rules remain in effect. Report the interrupted session boundary alongside the matched results.

A direct Lean helper may exit 137 under the 4 GiB limit. Require the ordered out-of-memory and death events for the same worker, container ID and image within the check interval. A confirmed kill on an initial attempt returns a memory diagnostic without a proof verdict. A missing receipt, a mismatched exit or a failure on confirmation still stops the campaign. The original helper fault remains unchanged. Its archived daemon trace supplies the resource diagnostic for the solo checkpoint. Run the failed source in isolation offline before starting the continuation.

Use the private parent archive and the separate balance seal. The balance commands cannot reopen the parent or authorize replacement calls.

```sh
npm run tool-match -- balance status
npm run tool-match -- balance rehearse 3
# Use only the remaining balance for this continuation
npm run tool-match -- balance start 3 MANIFEST
npm run tool-match -- balance stop
npm run tool-match -- balance audit
```

The combined comparison lives in `.data/campaigns/tool-match-01-balance/live/comparison.json`. It includes the original completed assignments and both parts of the interrupted solo budget. Use the separate status files to inspect each charge.

## Proposed deadline continuation

The first balance ledger stopped on a timed-out helper check. The `deadline` mode is a separate protocol for the remaining assignments. Check that the revised plan remains within scope before live use. It authenticates both earlier manifests, ledger heads and worker traces. It uses the same solver, timeouts, 4 GiB limit, proof rules, order, histories and scoring. The interrupted solver sees its own additional failed draft and timeout. Charge all three segments to that same solo assignment. Round each earlier elapsed debit up separately for admission and retain measured milliseconds for the report.

Only an initial attempt can receive a timeout observation. Require a typed local deadline, successful forced cleanup and a matching worker start, kill at or beyond the deadline and exit 137 on the same container and image. No diagnostic is inferred from partial output. A timeout has no mathematical verdict. Unexplained exits, unverifiable cleanup, missing evidence, failed confirmations and failed controls still halt. The historical timeouts remain recorded as interruptions.

Run `npm run tool-match -- deadline status`, then `npm run tool-match -- deadline rehearse 3` offline. After checking the revised scope and remaining balances, use `npm run tool-match -- deadline start 3 MANIFEST` with its seal. Use `deadline stop` to drain or `deadline audit` to reconstruct the continuation. Keep the two earlier ledgers read-only. The combined comparison is under `.data/campaigns/tool-match-01-deadline/live`.

## Final unopened block

If the second problem exhausts every call and its last helper loses the live verifier receipt, keep the interruption unscored. Review the worker trace, reproduce the interrupted journal offline and check the archived bytes in isolation. A later replay cannot supply a missing live verdict.

The one-use `finish` command checks the sealed histories and terminal hashes, the worker deadline evidence, settled costs and all three unopened keys. It reruns the controls on the current revision. It preserves the original assignment plans and excludes all previous threads. No closed or interrupted assignment can receive another call. All existing limits and stop rules still apply.

Use `npm run tool-match -- finish status` and `npm run tool-match -- finish rehearse 3`. Under the remaining authorization use `npm run tool-match -- finish start 3 MANIFEST` once, then `npm run tool-match -- finish audit`. The deadline directory holds the additional execution receipt and block results. Keep the interrupted row in the cost totals and exclude that pairing from win and loss counts.
