# Forecasting and bounded search

**Default behavior** — ProofSwarm checks feasibility, meters whole waves, and runs the configured policy under hard attempt limits. The portfolio uses a reproducible single-writer order. Unknown means there is no supported estimate for this exact scope. No prediction automatically selects, rejects or abandons a target.

The [roadmap](predictive-search-roadmap.md) defines the claims and decision gates. These are research-branch capabilities. The existing releases and frozen study protocols remain separate.

## Try it without a provider

Use Node 24.6 or newer and the locked dependencies. The six commands below use synthetic data and need no checker, network, credentials or existing database after installation.

```sh
npm ci
npm run build
node benchmarks/forecast/cli.ts demo
node benchmarks/forecast/cli.ts inventory --fixture
node benchmarks/forecast/cli.ts assess --fixture
node benchmarks/forecast/cli.ts backtest --fixture
node benchmarks/forecast/cli.ts shadow --fixture
node benchmarks/forecast/cli.ts report --fixture
node --test tests/forecast-*.test.ts
```

`demo` shows the direct route when memory has no matches, followed by four separate simulated outcomes. A success ends search after one charged call. Exhaustion uses all three. A fault leaves usage unknown. A repeated failure stops before a third identical attempt. Check the reservation, settlement and decision digests in each timeline. The separate `shadow` fixture demonstrates a late proof that a proposed stop would lose. All fixture scores, including any passing gates, describe the simulation only.

## Assess a real declaration

After [installing the pinned catalogue](mathlib.md), inspect it without starting search.

```sh
node benchmarks/forecast/preflight.ts
node benchmarks/forecast/preflight.ts ComplexityTheory.P_ne_NP 6
node benchmarks/forecast/cli.ts assess --target ComplexityTheory.P_ne_NP 6 0.75
```

The preflight reports the declaration digest, structural features, eligibility and potential strategy exposure. Static inspection leaves worker availability unchecked. A reference is reserved for engineering controls. Public difficulty metadata is an optional comparator. It never rules out a target. Split candidates must be checked, and the grouping heuristic cannot establish mathematical independence. Review linked definitions and close variants before sealing a split.

`assess --target ID [calls] [floor]` considers a five-minute direct proof writer. It reports reachable cumulative horizons and the first tested horizon whose lower band bound and point estimate meet the floor. A six-call policy truncated at three may behave differently from a three-call policy. `insufficient_evidence` means no supported forecast, while `no_tested_budget_meets_floor` means tested forecasts fell short. A band describes a population of similar estimates. It cannot certify an individual theorem.

For a [frozen memory panel](../benchmarks/team/README.md#check-that-memory-can-change-a-prompt), run `node benchmarks/forecast/preflight.ts --panel "$PANEL"`. Potential retrieval, successful rechecking and demonstrated use are separate quantities. Zero possible matches rules out this comparison. The single writer remains available. The schedule thresholds refer to serial opportunities. Frozen parallel policies can act only after a complete wave.

A valid CLI result, including abstention, exits 0. Malformed input exits 1. A valid panel with no possible exposure exits 2. Always inspect audit reasons and exclusions even after exit 0.

## Inspect historical evidence

Stop writes to the source stores before taking a snapshot. Use an explicit local study root. With no path the CLI defaults to fixtures. Keep output under ignored `.data/forecast/`.

```sh
mkdir -p .data/forecast/audit
for task in inventory backtest shadow report
do
  node benchmarks/forecast/cli.ts "$task" --data .data > ".data/forecast/audit/$task.json"
done
```

- `inventory` reads diagnostics, team panels and dashboard records. The adapters copy SQLite state with its journal before inspection, hash inputs, reconcile reservations and revalidate proof evidence. Inspect `totals`, `sources`, `groups`, `ledger` and `reasons`. Completed records can include a stopped run. `observed` identifies fully observed eligible outcomes. Missing token amounts stay unknown even when a partial sum is available.
- `backtest` returns metrics by policy, cohort, initial budget, decision boundary and horizon. Compare the pooled cost table to compatible length strata. Quantiles weight families equally, then targets, then repeated runs. Median absolute error, pinball losses, coverage, excess cost, Brier improvement, calibration and sensitivity require held-out evidence. A null metric is unavailable. Keep setup, worker-seconds, elapsed time and replay distinct.
- `shadow` shows repeated-failure stopping decisions on completed waves. A random checker challenge and diagnostic location can change on every invocation. Normalize them for comparison only. The original checker output remains intact. The historical comparison uses recorded script digests. Never assign an outcome to a reordered queue or a new continuation.
- `report` combines the evidence and gates. The real history adapter marks inspected data as development only. Its default assessment deliberately abstains. Use `assess --target` or the dashboard for a new request. The same source digest across reports identifies one snapshot. A changing or invalid source requires review.

## Run and inspect a bounded queue

Install Lean per [Run it](../README.md#run-it). Start the loopback server with `npm start` after building. Open [Forecast](http://127.0.0.1:3000/#forecast). The quick queue uses local tactics only. Choose targets and total attempts, change the sort order, then select **Run queue**. Sorting changes the view only. Watch final checks separately from checked helpers. **Pause** drains the current wave. **Resume** continues with the original allowance and deadline. **Stop** ends pending work. Download receipts and refresh to reconcile the campaign. An unsettled wave remains charged after a restart.

**New run** shows prerequisites, support, resource limits and pause reasons. Choose a search mode.

| Mode | Behavior |
| --- | --- |
| Shadow, default | Record recommendations beside the actual capped actions. Preserve the configured strategy when a discretionary suggestion differs. |
| Guarded | Additionally stop an unchanged route after two consecutive matching failures. This is an explicit engineering safeguard with unproven savings. |
| Baseline | Stay with the configured strategy under the same mandatory reserves and limits. |

All modes protect final verification when choosing between auxiliary work and a direct attempt. Fixed call ceilings apply to waves and campaigns. A metered slot defaults to 45 seconds and 20,000 reported tokens, a local slot to 2 seconds and zero tokens. These admission thresholds are independent of measured p90 costs. A check may take longer. Reservation context records preflight, forecasting and decision overhead in milliseconds. The absolute ledger deadline continues through pauses. Active time shown in the UI can be shorter. Token metering arrives after a wave, which can exceed its reservation. Missing usage, an overrun or an unfinished reservation blocks further dispatch. A strict token guarantee is unavailable for provider calls. Paired runs have per-arm limits plus a shared envelope. A single overrun halts its campaign.

To disable discretionary decisions, pause, wait for workers to settle and select **Use baseline**. This applies to all paused campaign members. The equivalent local request uses the run ID from the receipt.

```sh
curl -f -H 'Content-Type: application/json' -H 'X-ProofSwarm: 1' \
  -d '{}' "http://127.0.0.1:3000/api/runs/$RUN_ID/baseline"
```

For a new process without a profile, run `env -u PROOFSWARM_FORECAST_PROFILE npm start` after stopping the idle server. A resumed campaign retains its original context. On changed pins, solver, hardware or configuration, preserve prior receipts and stop the affected work. Never clear the ledger to resume. A previously unmetered live run cannot acquire a fresh balance through resume.

### Programmatic access

Use JSON requests on loopback with `X-ProofSwarm: 1`. `POST /api/forecast` takes a [run config](../shared.ts) and optional [guard settings](../server/forecast/guard.ts). `GET /api/forecast/<run-id>` returns the campaign chain. A preview makes no proposals.

```sh
curl -f -H 'Content-Type: application/json' -H 'X-ProofSwarm: 1' \
  -d '{"ids":["PS101","PS102","PS103"],"engine":"local","seed":"example","calls":6,"minutes":3,"budget":3}' \
  http://127.0.0.1:3000/api/queue/preview
```

`/api/queue/start` accepts the same [assignment](../server/forecast/queue.ts). `calls` and `minutes` apply to the campaign, `budget` to a target. Optional `quotas` reserve cohort slots and `priorities` weight shadow scores. Only a proof queue explicitly marked `live: true` can use a provider. The dashboard quick queue has no provider option. The [offline comparison](../server/forecast/portfolio.ts) also supports cost-only ordering and a seeded audit allowance of at most one tenth of each resource by default, rounded down. Exploration spends from both balances. With no sample, missed solves among deferred targets are unknown.

### Opt-in specialist path

For a separate, bounded single assignment, the [team configuration](../benchmarks/team/README.md#running-a-single-authorized-arm) supports `node benchmarks/team/run.ts --forecast-live <name>`. **This spends ChatGPT usage.** It takes a new `.data/team/<name>.json`, excludes memory and frozen panels and writes an exclusive journal under `.data/forecast/team/` with a separate ledger. The five serial arms retain their own feedback and graph rules. The guard protects a final slot before planning. The original `--live` protocol remains separate. No automatic retry, allowance reset, paid API fallback or external publication is enabled.

## Build a reviewed profile

The default installation has no active profile. Only prospective, standalone direct Mathlib proof runs with explicit configuration can produce one. The builder excludes paired campaigns, queues, engineering controls and specialist traces. A mutable run snapshot alone cannot establish a label.

1. Freeze the research design, revision, prior exposures, representative order, original settings, budgets, evaluation dates and endpoint before collecting evidence. Specify disjoint development and holdout declaration lists. Include previously inspected but unlogged families using `prior`. Use a future Unix timestamp in milliseconds for `expires`. The structural schema is `{development: string[], holdout: string[], prior?: string[], expires: number}`.
2. Run `node benchmarks/forecast/profile-builder.ts seal "$SPEC"`. The builder groups the pinned catalogue, including bridging aliases, rejects reused families and stores an exclusive split record. Keep the printed digest. The split design alone grants no allowance.
3. For an independently budgeted collection only, set `PROOFSWARM_MODEL` to an explicit installed solver name and `PROOFSWARM_FORECAST_EFFORT` to `low`, `medium` or `high` before starting the dashboard. Keep the settings for review and future previews. With this option, the runner inspects the CLI version and Docker image ID, pins the requested effort and checks for scope changes at each wave. The first attempted campaign for each assignment is binding. Never substitute a successful retry. Finish development before opening the held-out assignments.
4. Run `node benchmarks/forecast/profile-builder.ts build "$SPLIT_DIGEST"` from the same revision and environment. Inspect the resulting manifest for each assignment. If `batch` is present, follow the [blinded recheck procedure](replication.md#reviewing-a-complete-set) using its file and digest. Rerun the builder after review. It reconstructs the allocation, proof source, observed features, envelope, charges and checker evidence. A missing replay or invalid assignment leaves the profile unavailable. All versions are retained under `.data/forecast/profiles/`.
5. Review the metric reports before considering activation. Use `reportForecasts(rows)` from [models.ts](../server/forecast/models.ts) on the artifact's `rows`. For a separate reviewed deployment, set `PROOFSWARM_FORECAST_PROFILE` to the full verified profile digest and restart. No command automatically installs a candidate. A matching profile still has to pass the relevant gates. An expired or invalid artifact, unseen cohort, unsupported feature vector or unmatched horizon withholds affected predictions. Protect the entire private store and keep the trusted digest separately. Content hashes alone cannot identify the author.

The estimand is elapsed time from the first attempt start through settlement, or remaining settlement time at a later boundary. It includes proposal and verification. External provisioning, earlier queue time and independent replay have separate coverage. They are excluded from these quantiles. Add measured overhead before planning a campaign. No end-to-end completion guarantee is available. Repeated calls to the offline demo, build or report never create live evidence.

## Review challengers and roll back

The [review schema and synthetic example](../server/forecast/review.ts) define the plan and adjudicated result records. `report --fixture` includes example records in `review.history`. Prepare a fresh plan with `freezeCampaign` for the exact pins, solver, effort, hardware and failure profile. Supply matching milliseconds, explicit families, frozen alternatives, caps, planned independent blocks and a falsifiable checkpoint. Keep the protocol and supporting evidence locally with the plan.

```sh
node benchmarks/forecast/reviews.ts seal "$PLAN"
node benchmarks/forecast/reviews.ts finish "$PLAN_DIGEST" "$ADJUDICATED_RESULT"
node benchmarks/forecast/reviews.ts verify "$LATEST_DIGEST"
```

These operations create exclusive numbered files in `.data/forecast/reviews/`. Preserve the returned digest separately to detect truncation. A pending plan survives restart. Results must be adjudicated, time-consistent and attached to the expected plan digest. `refitChallenger` restricts the offline comparison to the declared families and dates. A changed failure distribution must be reported in the observed scope at adjudication. Review uses declared observations, so incomplete or unreliable monitoring is a reason to withhold deployment.

A drift or integrity mismatch records a rollback. A missed checkpoint, an inconclusive result, a retired hypothesis and an eligible advance are distinct decisions. Two inconclusive reviews of the same hypothesis and scope retire the approach. G4 compares matched campaign blocks against both writer and cost-only baselines. Review outcomes do not initiate dispatch. Keep all earlier artifacts and the original baseline available.

## What was adapted

The [Lean routing study](https://arxiv.org/abs/2606.04883) and its [MIT-licensed implementation](https://github.com/eth-sri/optimizing-lean-agents) motivated the failure-prefix comparison. Its simulation depends on its own attempt data. Local journals expose checked continuations under the original policy only. Replaying observed prefixes against a fixed writer needs no new inference and avoids assuming outcomes after a switch. No third-party solver stack, weights or trace files were imported.

[SATzilla](https://arxiv.org/abs/1111.2249) and [runtime prediction work](https://arxiv.org/abs/1211.0906) motivate comparing inexpensive structural features against a pooled lookup under equal scope. [BudgetPV](https://arxiv.org/abs/2611.26906) motivates separating preflight from later dispatch after feedback. These ideas are implemented locally. Any transfer of performance to a different model, prover or machine needs independent evidence.

## Verification and limits

Run the [isolated integration checks](research.md#reproducing-the-engineering-checks) in addition to the fixture commands. Neither successful CI nor a passing synthetic campaign validates a real forecast. The narrowest useful next evidence is a predeclared, fresh, fully metered family with a verified outcome or an observed cap under a pinned solver. It tests the evidence pipeline. A single outcome cannot satisfy a statistical gate. The [spending rules](predictive-search-roadmap.md#control-live-spending) apply independently of tool availability.
