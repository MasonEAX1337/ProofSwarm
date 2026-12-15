# ProofSwarm roadmap · Predicting when proof search is worth the cost

**Implementation record 1.1 · Starting point [ProofSwarm v1.0.0](https://github.com/MasonEAX1337/ProofSwarm/tree/v1.0.0) · v1.1–v1.5**

**Status** — Implemented on `research/controlled-search`. The milestone numbers identify capabilities. They confer neither a release tag nor a scientific result. Follow the [operator guide](predictive-search.md) for the demo, evidence pipeline, dashboard, controls and rollback.

**Decision to support** — Given this theorem, solver, machine and remaining budget, what is the chance of a verified proof, what will the search consume, and is the next attempt worth making?

**Product goal** — Give an honest answer before launching a search, revise it as Lean returns evidence, and spend a finite campaign budget on the most promising eligible work. The primary research test is whether this solves more distinct, complete targets under the same total limits as a simple single writer. A forecast says nothing definitive about mathematical truth, open status or novelty.

**How to use this document** — Implement the smallest useful path through each milestone. Preserve verification, honest accounting and independent evaluation. Treat feature sets, models, algorithms, version boundaries and proposed thresholds as hypotheses. Replace a failing method as soon as the evidence warrants it. Record the decision and run the replacement through the same tests. No release or large experiment is required to finish the engineering work.

[Decisions and pivots](#decisions-and-pivots) · [Contracts](#contracts) · [Milestones](#milestones) · [Evaluation](#evaluation) · [Acceptance tests](#acceptance-tests) · [Completion](#completion)

## Implementation and decisions

The checked requirements below indicate working mechanisms, including the documented fallbacks. The tests cover engineering behavior. Prospective performance gates remain independent.

| Scope | Delivered and verified | Implementation revisions |
| --- | --- | --- |
| v1.1 · R11.1–R11.4 | T01–T03 in [target tests](../tests/forecast-targets.test.ts) and [offline workflow](../tests/forecast-cli.test.ts). [Pinned catalogue and panel inspection](../benchmarks/forecast/preflight.ts) separates access, scheduling and retrieval. | `92878c3`, `915921b`, `cb350b5` |
| v1.2 · R12.1–R12.4 | T04–T06 in [latency checks](../tests/forecast-runners.test.ts), [historical accounting](../tests/forecast-history.test.ts), [profile replay](../tests/forecast-profile.test.ts) and [forecast metrics](../tests/forecast-models.test.ts). Missing setup or usage remains explicit. | `b001c79`, `2b6bcb1`, `a4b5bac`, `e333e1f` |
| v1.3 · R13.1–R13.4 | T02, T07–T08 in target, profile and metric tests. [Scoped fits](../server/forecast/models.ts) compare grouped frequency, optional catalogue rating and regularized logistic regression. [Floor queries](../server/forecast/profile.ts) use completed waves only. | `2b6bcb1`, `6254cf1`, `1982262` |
| v1.4 · R14.1–R14.5 | T09–T12 in [ledger tests](../tests/forecast-budget.test.ts), [both runner paths](../tests/forecast-runners.test.ts), workflow and metric tests. [Shadow replay](../benchmarks/forecast/shadow.ts) retains the cost of work already dispatched. | `c5bb2dc`, `abf53fa`, `915921b`, `67c527f`, `cb350b5` |
| v1.5 · R15.1–R15.5 | T13–T15 in [portfolio tests](../tests/forecast-portfolio.test.ts), [queue tests](../tests/forecast-queue.test.ts), [persisted review](../tests/forecast-reviews.test.ts), profile and runner tests. Local desktop and mobile checks exercised [Forecast](../src/Forecast.tsx), blocking, pause, fallback, resume, stop, completion, export and refresh. | `91f68a0`, `c54515a`, `a4b5bac`, `1982262`, `0f47c93`, `cb350b5` |

### Operating decisions

- **G0 passed for reconciled inputs with exclusions.** Preserve original journals. Quarantine unresolved dimensions, unconfirmed finals and incomplete outcomes. A run and its replay receive at most one credit. Close any comparison that cannot expose a different action. No historical result is an untouched holdout.
- **G1 and G2 untested for deployment.** All inspected evidence stays in development. No production probability fit or cost range was activated. The operator sees hard caps, observed measurements and explicit unknowns. Legacy timing cannot recover every setup or review cost. The prospective cost window spans attempt start to settlement, including checking. External provisioning and independent replay need separate measurements. The [operator guide](predictive-search.md#build-a-reviewed-profile) specifies the narrower supported collection path.
- **Prospective difficulty screening.** [Phase 7](difficulty-screening.md) implements a separate first-rejection ranking test and G3 shadow decisions after two checked rejections. Log proposed deferrals before purchasing matched reviews. Keep both reviews and withhold individual probabilities and automatic stops. This study has its own registration and spending limits. Interrupted follow-ups block inference and the extension. The [offline priority preview](difficulty-screening.md#try-a-repair-queue-offline) offers a separate way to test ordering with every family retained. Any scheduling claim still requires G4.
- **G3 inconclusive.** Check repeated failed scripts and normalized diagnostics against the recorded continuation. A random audit marker obscured repeats. Strip it only from comparison features and preserve every original certificate. Missing continuations prevent a safety pass. Discretionary stopping is off by default. An operator can explicitly enable deterministic duplicate protection. Use the [budget ledger](../server/forecast/ledger.ts) for caps and mandatory final reserves in every mode.
- **Repair allocation.** [Phase 8](repair-priority.md) freezes equal-budget selections before any repair. It tests first-route priority against seeded and cost-only choices in matched blocks, keeps surviving writers through isolated interruptions and charges every selected call. Shared outcomes support a prospective screen only. Independent deployment evidence is still required.
- **Adaptive repair budgets.** [Phase 9](adaptive-repairs.md) adds a statement-only ProofNet-Verified panel. It compares transferable repair slots with fixed priority, original order, first-turn cost, fresh attempts and a local complete-only rule. All policies spend the same number of turns and share the same deadlines. The independent portfolio deployment requirement remains in force.
- **Repair versus fresh.** The [Phase 10 offline screen](diagnostic-choice.md) uses only initial Lean diagnostics for repair selection. It evaluates the opportunity cost of a new target by holding out entire ProofNet portfolios. The live trial threshold is separate from the validation and deployment gates. No user-facing probability or automatic allocation is enabled.
- **Proof progress.** The [Phase 11 screen](proof-progress.md) checks local propositions, shrinking goal lists and a conditional suffix in isolated Lean. Its [replay](../benchmarks/minif2f/phase11.ts) charges measurement time against fresh and repair alternatives. Conditional results never earn mathematical credit. Run `node benchmarks/minif2f/progress-probe.ts preflight` for synthetic controls. With the private source archives and frozen registration in `.data/phase11/registration.md`, run `node benchmarks/minif2f/phase11.ts` with `seal`, then `measure` once, then `audit`. Only audit is repeatable without new checks.
- **Automated lemma repair.** [Phase 12](targeted-repair.md) compares a single local edit with an unrestricted whole-proof correction under the same feedback and caps. Both arms verify complete original theorems. Its [runner](../benchmarks/minif2f/phase12.ts) separates natural and optional constructed failures in one three-writer budget. Between scanning and sealing, run `node benchmarks/minif2f/phase12.ts prepare` once to check whether a separate controlled panel is needed. If the next offline diagnostic times out before proposals begin, `node benchmarks/minif2f/targeted-panel.ts close-timeout` requires the matching archived timeout, charges its duration and seals the completed prefix without retrying. No automatic allocation or production promotion.
- **Compiler diagnostics.** [Phase 13](diagnostic-repair.md) preserves error positions on new benchmark rejections and infers candidate lemma edits from older messages without an extra Lean call. The [comparison](../benchmarks/minif2f/phase13.ts) charges localization to the targeted arm and scores complete proofs against a common wall deadline using separate three-writer waves. Uncertain hints never grant credit or enable automatic routing.
- **Hybrid repair.** [Phase 14](hybrid-repair.md) restricts an edit only when every compiler position lies in one supported local proof. The [runner](../benchmarks/minif2f/phase14.ts) freezes routes before any repair, shares identical full-proof purchases and charges both strategies for all common work. Whole-proof repair remains the default.
- **Mathlib reference repair.** [Phase 15](mathlib-retrieval.md) tests verified theorem names and signatures after an unknown reference. Both writers repair the full theorem. The [comparison](../benchmarks/minif2f/phase15.ts) charges lookup to retrieval and keeps all suggestions advisory. Research only.
- **Type-aware Mathlib retrieval.** [Phase 16](type-aware-retrieval.md) replays the failing step against the shortlist in isolated Lean. The [offline runner](../benchmarks/minif2f/phase16.ts) tests literal substitutions and goal-directed applications. A diagnostic never earns proof credit. Ordinary proof checking stays mandatory and the default repair policy is unchanged.
- **G4 untested.** The deployable queue uses a capped seeded writer with protected cohort slots. Opportunity comparisons use conservative cost bounds, include switch overhead and remain advisory. Cost-only and expected-yield rankings, bounded exploration and refitting are offline comparisons. No estimate of missed solves among unobserved deferrals is available. Failure-distribution drift is checked at adjudication using the recorded scope. No automatic model promotion is installed.
- **Pilot skipped.** A small feasibility trial cannot settle the missing independent validation or portfolio comparison. Resume evidence collection only for a predeclared decision the available observations can change. Keep the original allowance unused. No live work is scheduled.

The [method review](predictive-search.md#what-was-adapted) records the public methods used and why local trace replay replaced porting an external simulator. Preserve the private report, decision records and UI receipts under ignored `.data/forecast/`. Keep the original limits and acceptance thresholds below for the next independent evaluation.

## What the operator gets

| Milestone | Decision | Useful result even if modeling fails |
| --- | --- | --- |
| v1.1 | Is this target ready and can the strategy work here? | Block impossible runs and identify the missing prerequisite. |
| v1.2 | What will this cost on this machine? | Show measured costs and enforceable limits with explicit gaps. |
| v1.3 | How likely is a complete proof within this budget? | Explain what evidence is missing and avoid invented odds. |
| v1.4 | Should another attempt run? | Protect a final check, stop repeated failures and preserve spend across restarts. |
| v1.5 | What should run next? | Run a reproducible capped queue and show which decisions would change. |

**First demonstration** — Present a target with no relevant library entries, a feasible direct strategy and too little history to estimate success. The operator sees why memory adds no value here, what the direct run can spend and why odds are unavailable. In a simulation, the first attempt fails, a repeated failure triggers a change of route or a stop, and the final receipt reconciles every charge.

## Decisions and pivots

### Start with the cheapest decisive test

1. Read the [evidence guide](research.md), [review guide](replication.md), [diagnostics protocol](../benchmarks/study/README.md) and [team protocol](../benchmarks/team/README.md). Inspect the current checkout and the local journals if present. Preserve other work. Make no live calls.
2. Produce a read-only inventory by protocol, solver configuration and budget. Count unique families, targets, complete runs, final checks, verified targets, missing usage, invalid records and interrupted runs. Separate known, warmup and open cohorts. Reconcile with the source audits and explain every discrepancy.
3. **Decide what the data can support before training.** If many runs collapse to a few positive families, implement cost estimates, feasibility filters and abstention first. Skip fitting a production probability model. If cost records also fail audit, deliver hard limits and instrumentation first.
4. Build one path from a pinned target through assessment, a simulated proposal, a simulated checker result, an updated decision and a replayable budget receipt. Demonstrate one valid success, one exhausted failure and one infrastructure fault with no external services. Then generalize.
5. At each checkpoint record a falsifiable claim, the cheapest observation that would change the decision, a comparison, a resource ceiling and a stop rule. If no possible observation would change the next action, skip the experiment.

### Turn failure modes into tests

| Failure mode | Detect before scaling | Action when detected |
| --- | --- | --- |
| The catalogue rating ranks targets poorly for this solver | Compare it with a constant base rate on disjoint families | Keep it as a comparator. Remove unsupported difficulty cutoffs. |
| Many receipts describe the same few successes | Reconcile receipts → runs → distinct statements → independent groups | Use grouped estimates. Withhold unsupported probabilities. |
| Plans and helpers consume the run | Count final opportunities left in calls, wall time and tokens before each auxiliary action | Reserve synthesis and checking. Switch to a direct attempt if feasible. |
| Retrieved facts can never reach a prompt | Run the exact frozen retrieval and eligibility logic over the entire panel offline | Cancel a zero-exposure comparison immediately. Diagnose indexing, module coverage and relevance before another trial. |
| Every arm fails or every arm succeeds | Check endpoint variation in a small development sample | Close that design. Test a more informative cohort or a cheaper endpoint for engineering only. |
| Workers fail, repeat a script or run out of memory | Separate provider, checker, timeout, duplicate and proof-rejection codes | Stop identical retries. Reproduce the fault offline, repair it or quarantine that configuration. |
| A short model call leads to a long run | Time setup, generation, checking, waiting, shutdown and review independently | Address the dominant cost. Report a range and the next decision point. |

### Change course without waiting for permission

**P1.** Before each stage, write a decision record under ignored `.data/forecast/<campaign>/decisions/`. Include revision, hypothesis, alternatives, expected gain, evidence needed, caps, checkpoint, actual spend, result, decision, next test and rollback. Keep an append-only history. Commit a sanitized architecture note for durable changes. Mark replaced requirements with their successors in this roadmap.

**P2.** Use the following outcomes at every checkpoint. Distinguish evidence against one approach from lack of evidence about the problem.

| Observation | Required response |
| --- | --- |
| Impossible exposure, leakage, broken accounting or invalid verification | Halt affected work immediately, preserve records and fix the cause. Invalidate affected estimates. Rebuild on a clean split. |
| A valid comparison rules out the minimum worthwhile gain, or even perfect remaining outcomes cannot reach it | Retire the candidate for that scope. Implement the simplest viable alternative and test it. |
| Data are sparse, all one class, or uncertainty spans both meaningful benefit and harm | Mark inconclusive. Keep the cheaper validated behavior. Spend more only if a bounded test can resolve a named decision. |
| A method beats its comparator and meets every safety and evidence gate | Advance one stage for the tested configuration. Keep rollback available. |
| A cheaper method passes the same tests | Prefer it. Remove redundant complexity and retain a regression fixture. |

**P3.** A decisive failure triggers an immediate pivot. After two inconclusive attempts at the same hypothesis with no new signal, stop tuning. Identify a different mechanism, test the cheapest discriminator and implement the best supported replacement. Examples include replacing a sparse classifier with a cost table, replacing ineffective retrieval with direct search, or improving Lean worker cost before adding model calls. Work through independent milestones while a branch is blocked. If no affordable test can discriminate, close that branch with the working fallback and specify exactly what new evidence would reopen it.

**P4.** Change methods freely within the agreed scope. Freeze comparison rules before inspecting outcomes. A changed endpoint, threshold, solver, target selection or prompt creates a new protocol revision and requires fresh evaluation. Preserve the prior result. Never erase failures, relax the proof checker, retune on a held-out set, silently expand spending or wait out a doomed run.

**P5.** Apply a time limit to engineering investigations too. Start with a 20-minute checkpoint for an uncertain dependency, failing integration or model idea. At the checkpoint, show the new evidence and the next test. If the same obstacle remains with no new information, switch to a simpler implementation or isolate the dependency behind a tested interface. Run independent checks in parallel when they will not distort measurements. Give a revised estimate as soon as the current one is untenable.

## Contracts

### C1 · Define the prediction

For one eligible target at decision boundary `t`, estimate

```text
P(first complete proof accepted by the pinned checker before the joint limits
  | target features, solver and environment, starting budget, history visible at t,
    remaining budget, proposed continuation policy)
```

- **Before launch**, use only the frozen solution-free target and configuration. **After a probe**, condition on the actual visible history and charge the probe to the same budget. Exclude solved cases from the next-decision risk set.
- A budget specifies proposal count, elapsed seconds and reported tokens. All three must fit. Track concurrency, checker resource limits and a campaign deadline as well. Evaluate deadlines at completed decision boundaries. A verified result outside the declared envelope remains a proof, recorded separately from an in-budget success.
- Start with horizons of 1, 3 and 6 total proposals where supported. Show actual reachable boundaries for frozen parallel waves. Under one fixed starting policy, adjacent cumulative estimates must be monotone. Never multiply an independent-attempt rate to manufacture a curve.
- Record the original budget as a feature. A budget-aware planner may act differently when given three calls from the outset. Truncating its six-call trace only evaluates a prefix of that six-call policy.
- Return the smallest **tested** budget meeting a requested probability floor using the lower uncertainty bound. Return `insufficient_evidence` for unsupported horizons and `no_tested_budget_meets_floor` when supported estimates fall short. Never extrapolate to an unlimited solve time.

### C2 · Inputs, outputs and provenance

Use versioned strict schemas shared by offline tools, server and dashboard. Persist each decision and the inputs visible to it before dispatch. Append outcomes when known. The following fields describe required semantics. Names may follow repository conventions.

| Record | Required contents |
| --- | --- |
| Target | Pinned declaration, normalized statement hash, reviewed definitions and import hash, family group, cohort, eligibility and exclusions |
| Context | Git revision, protocol, engine, model, effort, prompt and policy hashes, concurrency, memory digest, checker and dependency pins, worker image, hardware and resource profile |
| Budget | Initial, reserved, consumed and remaining calls, tokens and seconds at run and campaign level, deadline, verification reserve and enforcement mode |
| Observation | Run and event IDs, decision index, role, start/end, visible diagnostics, usage or missing flag, checker class, exact certificate and replay digests where available |
| Forecast | Feature schema, training snapshot and split hashes, as-of event, scope, horizon, probability or null, uncertainty method and interval, resource quantiles, independent support, missing fields, expiry |
| Decision | Mode, available actions, selected action, reason codes, alternative, thresholds, remaining reserve, next checkpoint, override and final disposition |

**Example of a sparse-data assessment** — abbreviated synthetic output. The numbers specify a request and carry no empirical estimate.

```json
{
  "mode": "shadow",
  "boundary": 0,
  "requested": { "calls": 3, "seconds": 300, "tokens": 45000 },
  "probability": null,
  "interval95": null,
  "wallSeconds": { "p50": null, "p90": null },
  "tokens": { "p50": null, "p90": null },
  "recommendation": "defer",
  "reasons": ["insufficient_independent_families", "cost_profile_missing"],
  "nextCheck": "obtain_comparable_audited_history"
}
```

An unknown forecast must remain distinct from zero throughout storage, UI, sorting and export. Separate a mathematical target's priority from forecast confidence. A deferred target retains its reason and a condition for reconsideration.

### C3 · Labels and denominators

| Evidence | Statistical treatment |
| --- | --- |
| Complete accepted proof and matching fresh pinned replay | One positive per run at its first qualifying acceptance. Count a distinct normalized target once per campaign arm. Replay validates the label and adds no solve. |
| Full eligible budget observed, no accepted proof | Negative for that specific horizon. Time to eventual success is right-censored at observation end. |
| Earlier stop, interrupted reservation, provider failure, checker crash or resource kill | Retain actual cost and reason. Score only fully observed earlier horizons. Later outcomes are unknown. Include the assignment in operational totals. |
| Policy chooses to skip or stop | Count the action and actual spend in policy evaluation. Never infer that additional attempts would have failed. |
| Helper, plan, deletion test or retrieved fact | Intermediate feature after the check only. No final credit. |
| Inconsistent pins, unconfirmed proof, missing usage or duplicate event | Quarantine affected labels or dimensions, reconcile by immutable IDs and surface gaps. Unknown usage cannot certify a joint budget. |
| Fixtures, known references, replay-only jobs, demos and pilots | Separate engineering or development partitions. Exclude from confirmatory evidence. |

Report all assigned, eligible, attempted, fully observed, verified, deferred, interrupted and excluded counts with reasons. Show a conservative campaign result including operational failures and a separate assessment of label quality. Preserve ambiguous cases for sensitivity analysis. Use the [existing certificate checks](../server/evaluation.ts) and [blinded review procedure](replication.md).

### C4 · Measure compute honestly

- Predict calls, reported tokens and **wall time until verified completion or capped stop**, including setup and draining work already dispatched. Report median (p50) and a conservative planning quantile (p90) separately for each resource. If support allows, label a separate time-to-proof distribution conditional on success. A p90 cost estimate never guarantees a proof.
- Record cold/warm preparation, memory restoration, proposal generation, queue, Lean checking, shutdown and independent replay. Separate active search, end-to-end campaign time and deferred review. Use elapsed time for parallel work and sum worker durations only as worker-seconds. Record peak memory where available.
- Store raw usage definitions by provider. Include cached input once and avoid double-counting reasoning tokens included in output. Report missing amounts explicitly. CLI token counts measure usage. They do not establish FLOPs, power consumption or a dollar price.
- Use atomic reservations at both levels. Bound worker time with cancellation and cleanup. Token metering may arrive only after a call. Label that limit as checked between calls, reserve conservatively, record actual overrun and block further dispatch on overrun or unknown usage. If strict token enforcement is requested and unavailable, decline that execution mode.

## Milestones

Each milestone includes a usable capability, a deterministic test, a failure path, documentation and reviewable commits. The operating decisions above record narrower scopes and deliberate fallbacks.

### v1.1 · Evaluate a target before launch

**Question** — Can this search run correctly, and can the proposed strategy actually affect it?

- [x] **R11.1** Add a pure assessment library, strict schemas and a read-only CLI. Resolve the pinned local snapshot through [official targets](../server/official.ts) and [pins](../verifier/official/pins.ts). Detect unsupported declarations, stale dependencies, missing definitions, reference targets and unready workers separately. Inspection must work without model credentials.
- [x] **R11.2** Extract solution-free features including statement and definition lengths, binder and quantifier counts, logical structure, domain, exposed operators, split eligibility and relevant library coverage. Mark unavailable features explicitly. Use the [existing splitter](../server/decomposition.ts) where valid. Keep source identifiers for provenance and grouping only. Treat raw catalogue difficulty as an optional external baseline.
- [x] **R11.3** Extend [selection controls](../benchmarks/team/selection.ts) and [retrieval preflight](../benchmarks/team/preflight.ts). Test whether the arm has enough calls to differ, whether helpers can reach synthesis and which training facts could enter a prompt. Distinguish potential matches from successfully rechecked facts and actual use.
- [x] **R11.4** Return `eligible`, `defer` or `blocked`, reason codes, cheapest feasible route, and the next meaningful check. A missing optional library disables that strategy alone. A missing checker blocks execution. Never label a hard target mathematically impossible.

**Exit** — Inventory and assess a synthetic catalogue from a clean checkout and the local pinned catalogue when available. Repeated input produces the same content digest. No model, network, new proof generation or writes to source stores. Pass T01–T03. If static features add little, keep the eligibility and exposure checks.

### v1.2 · Forecast cost from audited history

**Question** — How long and how many resources will the proposed search consume, including failures?

- [x] **R12.1** Create separate read-only adapters for [diagnostics](../benchmarks/study/README.md), [team audits](../benchmarks/team/panel.ts) and dashboard records. Preserve protocol and worker versions. Reuse the [budget breakdown](../benchmarks/team/breakdown.ts). Report which data sources can reconstruct a decision boundary. Never silently pool incompatible arms or reinterpret old journals.
- [x] **R12.2** Build an event ledger and deterministic as-of snapshots. Reconcile initial reservations, completed batches, costs, outcomes and receipts. Store derived records with parent hashes. Missing source data yields an empty report with reasons and a working fixture demo.
- [x] **R12.3** Start with empirical medians and p90 by compatible policy, original budget and environment. Compare finer strata with a pooled compatible lookup. Back off to the simpler estimate when it wins. Mark unsupported environments unknown. For remaining cost, condition on reaching the current boundary.
- [x] **R12.4** Evaluate held-out median absolute error, p50/p90 pinball loss, p90 coverage, excess underestimation and support per dimension. Report wall and token errors separately. Include startup and checking in the estimate shown to the operator. Time each forecasting step itself.

**Exit** — A report reproduces the source denominators and explains unsupported estimates. Pass T04–T06 and gate G1 before labeling a forecast validated. If a simple lookup wins, ship the lookup. If no estimate is supported, show remaining caps, measured costs and unknown quantiles.

### v1.3 · Estimate probability within a budget

**Question** — Can observable evidence distinguish promising cases on unseen families?

- [x] **R13.1** Freeze family splits and feature cutoffs before fitting. Implement smoothed success frequency per comparable configuration as the first baseline. Compare against catalogue difficulty calibrated on training data where available. Include a missing-rating path.
- [x] **R13.2** Only if support allows, try a regularized logistic model with a small predeclared feature set. Fit preprocessing inside training folds. Compare cold-start scores separately from post-probe scores using diagnostic class, repeated failure signatures, verified progress, elapsed cost and remaining budget. Fit on the relevant at-risk cases only.
- [x] **R13.3** Produce a reliability table, Brier score, calibration gaps, abstention rate, interval width and performance by cohort. Report which families are outside support. Fit calibration only with development data. Test a more complex method only when a documented residual error could change a decision.
- [x] **R13.4** Supply `unknown`, `experimental` and `validated` states. Unvalidated scores remain offline. A ranker that improves ordering without good calibration may enter shadow comparison as a ranker. It cannot supply user-facing odds or trigger rejection.

**Exit** — Run a leakage challenge, grouped evaluation and abstention demo. Pass T07–T08. G2 controls numerical probability use. If the real data are sparse, demonstrate the full scoring path on synthetic fixtures and report the real limitation. Continue to budget protection independently.

### v1.4 · Reassess and stop in time

**Question** — Is one more proposal, a strategy switch or a different target the best use of the remaining allowance?

- [x] **R14.1** Implement one deterministic decision function with `probe`, `continue`, `switch`, `stop`, `defer` and `complete` actions. Call it before launch, before each serial reservation or entire parallel wave, after settled results and on resume. Make budget exhaustion and verifier integrity independent of forecast quality.
- [x] **R14.2** Default to shadow mode. Persist the recommendation and actual action separately. Compare against one capped writer. A probe is one budgeted direct attempt with a checker result. Skip it when the result cannot change the next decision. Reuse the result, including any accepted proof.
- [x] **R14.3** Protect enough calls, time and tokens for at least one full final attempt, checking and cleanup before allocating a plan or helper. If that cannot fit, take the viable direct route or defer. Normalize duplicate scripts and diagnostic signatures. After two unchanged failures with no new evidence, require a materially different action or stop that route.
- [x] **R14.4** Where validated, compare the estimated incremental chance of a verified final per additional scarce resource with the best feasible alternative. Include switch overhead and lost state. Require evidence for the proposed continuation. If the comparison is unsupported, use deterministic limits and the capped writer. Never treat uncertainty alone as grounds for a permanent rejection.
- [x] **R14.5** Replay proposed early stops on matched historical prefixes. Count every lost later success, calls and time avoided, unchanged decisions, and work already dispatched. Show a timeline and a one-command disable path. Rollback preserves consumed budget and receipts.

**Exit** — Pass T09–T12 with simulated workers. G3 controls a bounded policy comparison. Without support, deploy only deterministic preflight and cap enforcement for the new mode. Keep predictive stops in shadow.

### v1.5 · Prioritize a portfolio and learn safely

**Question** — Does selecting and revisiting targets improve verified output across a whole queue?

- [x] **R15.1** Score an eligible queue under one persistent campaign budget. Begin with equal target value. Support declared research priorities and quotas by cohort. Keep an unweighted distinct-solve count visible. Do not substitute known warmups for an open-problem objective.
- [x] **R15.2** Compare a seeded single-writer queue, a cost-only queue and the proposed policy offline. Replay only observed, compatible prefixes. Mark changed orders, switches and unseen continuations with unavailable outcomes as unknown. Use simulation to test mechanics and G4 to measure real benefits. For a first scoring rule, divide priority times estimated incremental success by the largest fraction of remaining calls, seconds or tokens consumed. Use measured or predicted median incremental costs for ranking and conservative reserves for feasibility. When predictions are missing, apply the seeded baseline. Reject zero denominators. Recompute after each boundary and break ties reproducibly.
- [x] **R15.3** Hold out a small, predeclared exploration allowance for a seeded random sample of uncertain or deferred eligible targets. Default maximum is 10% of each campaign resource, rounded down. Log the selection probability and rejected pool. Never explore invalid targets or spend beyond the campaign. With no audit sample, report the blind spot.
- [x] **R15.4** Display a sortable queue, cost ranges, evidence counts, uncertainty, next action, defer reason, progress, spend versus caps and last decision change. Show final checks separately from helpers. Expose pause, stop and safe fallback. Display unavailable forecasts as unavailable.
- [x] **R15.5** Append outcomes after adjudication. Freeze the model within a campaign. Refit a challenger offline between campaigns, compare on fresh time-ordered families, and retain the previous artifact. Changed pins, model, effort, hardware or failure distribution trigger scope checks. Disable affected predictions on drift or integrity failure and log the rollback.

**Exit** — Pass T13–T15 and demonstrate the whole system on a clean checkout. G4 controls automatic promotion for a named scope. If it fails, finish with a usable capped queue, shadow forecasts and an exact account of what remains unproven.

### Integration boundaries

| Surface | Implementation requirement |
| --- | --- |
| Offline tools | Prefer native TypeScript, Zod and existing local storage. Suggested entry point is `benchmarks/forecast/cli.ts` with `demo`, `inventory`, `assess`, `backtest`, `shadow` and `report`. Include new code in [tsconfig.json](../tsconfig.json). No live adapter import side effects. |
| Dashboard | Wire [New run](../src/Research.tsx), [app state](../src/main.tsx) and [server routes](../server/index.ts) to the same assessment. Enforce limits server-side in [the runner](../server/runner.ts) for single, paired and resumed runs. Reserve the whole wave before dispatch. A client refresh cannot reset a budget. |
| Specialist search | Integrate at the [serial decision boundary](../server/team.ts) and [CLI](../benchmarks/team/run.ts). Map arms explicitly. Use a new audited protocol for early exits. Preserve the frozen wave and team protocols, original digests and existing audit semantics. |
| Storage | Keep derived data, rankings, models, journals and decisions in ignored `.data/forecast/`. Separate immutable events from mutable dashboard state. Use transactions and idempotency keys for reservations. Never migrate original journals in place. |
| Safety | Keep loopback serving, pinned isolated Linux verification, statement guards, axiom checks and resource limits. Never execute generated Lean on the host. Only an explicitly invoked live path may use the authenticated ChatGPT CLI. No paid API fallback, provider calls in CI, public study data, credentials or upstream submissions. |

## Evaluation

### Learn from public work and test locally

Use the first offline cycle to compare a simple local baseline against one relevant published idea. Record data requirements, license, operating cost, missing inputs and the reason to reuse or replace it. Do not port a research stack before checking that its inputs exist here.

| Starting point | Adaptation to test |
| --- | --- |
| [SATzilla](https://arxiv.org/abs/1111.2249) | Select among feasible strategies using cheap instance features. Include feature computation in the measured cost. |
| [Algorithm Runtime Prediction](https://arxiv.org/abs/1211.0906) | Compare empirical runtime baselines with a feature-based predictor. Preserve censored observations. |
| [Optimizing the Cost-Quality Tradeoff of Agentic Theorem Provers in Lean](https://arxiv.org/abs/2606.04883) and [authors’ implementation](https://github.com/eth-sri/optimizing-lean-agents) | Test whether failed Lean attempts predict the value of continuing versus changing direction. Check trace compatibility before adapting code. |
| [BudgetPV](https://arxiv.org/abs/2611.26906) | Separate an initial choice from later allocation after verification feedback. Start with strategies already available locally. |

Published results are design leads. Calibrate every estimate against the local solver, workload and hardware.

### Freeze the evidence before comparing methods

1. **Group before splitting.** Group normalized duplicates, variants, repeated targets, shared source families, modules and closely linked dependencies conservatively. Assign connected groups to one partition. Record ambiguous links. Keep demonstrations, pilot targets, earlier evaluations already inspected and their relatives out of the final holdout. Treat previously seen results as development evidence.
2. **Seal a manifest.** Record cohort, seed, splits, filters, exposure history, exact configuration and code hashes, clocks, budgets, comparator, primary metric, minimum useful effect, precision target and stop rules. Fit transforms, retrieval libraries and calibration using development groups only. Evaluate a locked candidate once on untouched groups. Use fresh groups after changes.
3. **Prevent leakage.** Exclude proof bodies, solution comments, future diagnostics, final statistics, access to another arm, mutable memory and target IDs from predictors. Allow only the failures visible at that boundary. Permute identifiers and mutate hidden future outcomes in tests. The earlier score must stay unchanged.
4. **Estimate uncertainty at the right level.** Weight families equally for forecasting metrics, then targets within family, then repeats within target. Report raw counts as well. Use paired family resampling for comparable forecasts. For interacting queue decisions resample independent matched campaign blocks, preserving within-block order and budget competition. Report 95% intervals and seeds. A degenerate sample cannot support a precision claim.
5. **Evaluate selection bias.** Count every target offered to the scheduler. Report coverage by cohort, verification among explored deferrals, potential missed solves and their uncertainty. Estimate population effects only where the design supports them. A score computed on a chosen subset cannot establish queue-wide benefit.
6. **Compare against the right alternative.** Freeze the same eligible pool, starting knowledge, model settings, hardware and global calls, wall time and tokens. Include screening, checking, failed probes, restoration and shutdown. Isolate stores and randomize arm order. Compare distinct verified targets per equal budget first. Report solves per hour and per million measured tokens, with missing usage flagged. Compare conditional time to success only alongside failure rates.

### Decision gates

These are **proposed operating defaults** for the first protocol. They express design choices. Their usefulness still needs testing. Refine them before seeing evaluation results using the inventory, expected base rate, attainable precision and cost. Predeclare a primary horizon and comparison. If the required sample cannot fit the campaign, stop at a descriptive result. Do not buy observations simply to cross a count threshold.

| Gate | Evidence required to advance | Fallback |
| --- | --- | --- |
| **G0 · Integrity** | Every input is reconciled or quarantined with a reason. Zero unexplained duplicates, split overlap, leaking features or credited finals without replay. For a comparison, the intervention can change the proposed action. | Repair or disable the affected path before any live trial. |
| **G1 · Cost** | For each displayed validated resource, at least 30 independent held-out groups in scope. Empirical p90 covers at least 85% of cases. Report coverage interval and both quantile losses. Replace a compatible simple lookup only with at least 10% lower mean pinball loss across p50 and p90 and no worse p90 undercoverage. | Keep a supported lookup. Label weaker evidence descriptive or unknown. |
| **G2 · Probability** | Before fitting a candidate, require at least 10 distinct positive and 10 distinct negative development groups. For validation require at least 30 untouched groups with at least 8 positive and 8 negative groups. Use one preselected representative run per group for these support counts. Require at least 80% coverage, a paired 95% interval for Brier improvement entirely above zero against the strongest preselected simple baseline, and absolute calibration gaps ≤0.10 in prespecified supported bins. | Abstain outside supported bins and cohorts. Keep unsupported models offline. Use cost and feasibility alone. |
| **G3 · Stopping** | In shadow replay, decisions actually change, no budget invariant fails, at least 15% of total wall time or tokens is saved on eligible traces, neither resource increases, and no observed later verified target is lost. Require both successes and failures in the full comparison pool. Require the one-sided 95% upper bound for the risk of losing a later win to be ≤5% among independent proposed stops. | Preserve final opportunities and hard limits. Skip predictive stopping or replace the rule. Continue evaluating ranking independently. |
| **G4 · Portfolio** | In a prospective, matched, independent comparison, improve the distinct solve fraction of the offered pool by at least 5 percentage points at equal caps over the fixed writer. Require a paired 95% lower bound above zero, no cap violations, no unaccounted usage and no breach of prespecified cohort floors. Compare with the cheaper cost-only policy before retaining complexity. | Leave the candidate in shadow. Keep the simpler supported policy active and report the limiting condition. |

For G2, use the mean squared error of probability against the binary endpoint (Brier score). Score only predeclared at-risk cases with observable labels at the horizon. Include abstentions on those cases using the frozen baseline. Report scored-only metrics, unknown outcomes and sensitivity to missing labels separately. Calculate prediction coverage over all eligible cases. Start with probability bands below 0.2, 0.2–0.5 and above 0.5, requiring at least 10 independent groups per displayed band. Report calibration uncertainty, and withhold individual odds when uncertainty is too wide to distinguish the proposed actions.

For G3, define a missed win as a later verified success in a trace the rule would have stopped. Select one fully observed case per independent family before looking at the outcome. With zero misses in `n` independent comparable cases, the exact one-sided 95% upper bound is `1 − 0.05^(1/n)`. At the proposed 5% tolerance this takes at least 59 cases. Fewer cases leave the rule in shadow. If observation is incomplete or independence is doubtful, withhold promotion.

For G4, precompute the number of independent blocks needed for the chosen effect and uncertainty. A single lucky queue cannot pass.

### Control live spending

**Offline comes first.** Repository inspection, replay of existing records, synthetic tests, shadow simulation, development and CI launch zero model proposals. Existing study budgets do not renew. Every live experiment must have a distinct finite manifest and an explicit live invocation. The following optional pilot is a proposed upper bound for the implementation goal.

- **Question** — Can a simple writer reach a final check and produce both outcomes on fresh development families? Skip the pilot if current comparable evidence answers this, the setup is invalid, or neither outcome would change the plan.
- **Design** — Preselect six independent development families, one eligible target each, separate from final evaluation. Use a single writer, at most three serial proposals per target. Freeze the first three and second three before launch. Record how they were chosen. Start with a no-inference rehearsal and a known verifier control.
- **Total ceiling** — Up to 18 proposals, 250,000 reported tokens and 30 minutes of elapsed live work across **all** targets, probes, retries, alternatives and restarts, whichever binds first. Use a smaller ceiling when sufficient. Enforce timeouts and a final-check reserve. Stop before a call whose conservative reserve cannot fit. Report any last-call metering overshoot.
- **Checkpoints** — After the first target, validate metering, evidence and final opportunity. After three, inspect final-check coverage and the range of outcomes. If no final check was possible, the mechanism never engaged, or an infrastructure fault invalidates the premise, stop immediately. If both outcomes already appear and settle the question, stop. With one outcome, run the second block only if it can change the decision.
- **Close** — A uniform pilot is inconclusive about comparative performance. Change the development cohort or solver design offline. Mixed results establish feasibility only. Do not fit or promote from the pilot alone. No automatic second pilot, paid fallback, renewed allowance, unattended campaign or full comparison under this goal.

A larger comparison is a separate, costed experiment. Prepare the smallest defensible design and its expected range only if the mechanism works and there is a credible path to a decision. Report the **next checkpoint** with assumptions, observed throughput, elapsed time, remaining range and dominant bottleneck. Replace stale estimates promptly. Never turn a per-run estimate into a guaranteed project completion time.

## Acceptance tests

Write these as failing tests before implementing each behavior. Use deterministic clocks, recorded synthetic checker verdicts and stubbed provider calls. A fixture exercises control flow only. Retain isolated real-checker integration tests for verification integrity.

| ID | Requirements | Scenario and expected result |
| --- | --- | --- |
| T01 | R11.1, R11.4 | Fresh checkout, empty history and no credentials. Demo completes, missing prerequisites have specific reasons, provider calls equal zero. |
| T02 | R11.2, R13.1 | A theorem is renamed, duplicated and placed in a different variant. Related targets stay in one group. Changing hidden proof text or future verdicts leaves the initial feature vector and score unchanged. |
| T03 | R11.3, R11.4 | Empty library, all-miss library and identical feasible schedules prevent the respective comparisons before dispatch. A single eligible writer remains selectable. A reachable fact is counted separately from verified reuse. |
| T04 | R12.1, R12.2 | Multiple receipts for one success, one helper-only run, an interrupted run and a replay with changed pins produce exactly one credited final. Source files remain byte-identical. |
| T05 | R12.2, R12.3 | Two concurrent 10-second workers overlap fully. Record 10 elapsed seconds and 20 worker-seconds plus separate setup. Cached input is counted once. Missing usage remains null and blocks further live work. |
| T06 | R12.3, R12.4 | A synthetic cost table with hand-computed quantiles, a cold start and a slower checker reproduces expected totals and forecast errors. Unsupported hardware yields a fallback. |
| T07 | R13.1–R13.4 | Hundreds of duplicate runs from two families, a single-class sample and an unseen cohort all fail support. A deliberately miscalibrated candidate loses to the baseline. |
| T08 | R13.2–R13.4 | On a supported synthetic set, predictions are reproducible and bounded. Post-probe scores use only visible evidence. A probability floor beyond the tested range returns no qualifying budget. |
| T09 | R14.1, R14.2 | Shadow mode leaves the exact original action sequence unchanged. A successful probe is charged once and ends search. A stop within a parallel wave cannot erase in-flight costs. |
| T10 | R14.1, R14.3 | A plan fits the call count but would consume final checking time. The system takes the feasible direct route or defers. Repeated unchanged diagnostics cannot trigger an identical third attempt. |
| T11 | R14.1, R14.5 | Concurrent starts, crash after reservation, stale resume, retry and last-call token overshoot cannot double-spend, reset limits or dispatch after a stop. Verify both execution paths. |
| T12 | R14.4, R14.5 | A winning late proof is lost under a proposed stop. The replay reports the loss and G3 fails. A tiny sample with zero losses stays in shadow. A different unobserved policy receives no invented outcomes. |
| T13 | R15.1–R15.3 | Seeded queues reproduce ordering, tie breaks and exploration. A known warmup cannot displace a protected open cohort. A deferred audit counts against the same total budget. |
| T14 | R15.4, R15.5 | In the local UI, verify unknown, blocked, running, stopped and complete states. Change model or pins, confirm rollback preserves costs, then reload and reconcile with the ledger. |
| T15 | R15.5, P1–P5 | Simulate a failed candidate, an expired checkpoint, inconclusive data and a supported improvement. Verify the recorded replacement or fallback, sealed prior results, fresh split requirement and reproducible evidence report. |

### Reproducible operator workflow

The implementation should supply these offline commands or document equivalent commands in the same commit. Use synthetic inputs by default. Selecting a local study requires an explicit path. The CLI must distinguish a valid abstention from malformed input through structured results and exit codes.

```sh
npm run build
npm test
node benchmarks/forecast/cli.ts demo
node benchmarks/forecast/cli.ts inventory --fixture
node benchmarks/forecast/cli.ts assess --fixture
node benchmarks/forecast/cli.ts backtest --fixture
node benchmarks/forecast/cli.ts shadow --fixture
node benchmarks/forecast/cli.ts report --fixture
```

Run the existing [integration checks](research.md#reproducing-the-engineering-checks) when changes affect the relevant verifier or runner. Exercise the dashboard locally, including retries and refreshes. For each checkpoint report passed, failed and skipped checks, commit hash, observed costs, gate decisions and the next finite action. Commit and push coherent public-safe changes regularly on the research branch. Verify CI on the pushed revision. Keep original data and derived results private.

## Completion

**Engineering is complete** when an operator can inspect a new target, see a supported budget range or a clear unknown, understand why a strategy is eligible, run a bounded search, observe a changed or stopped decision, resume without resetting costs and reproduce the final accounting. The demo must also work from a clean checkout with no private data. All T01–T15 behaviors need passing checks or documented, equivalently tested replacements.

**Research status is separate.** Report G0–G4 as passed, failed, inconclusive or untested with scope and evidence. A failed model may be a useful result. Keep unsupported automation disabled. Never claim a predictive advantage from a synthetic demo, an uninformative trial or a private pilot alone.

### Handoff

- A current roadmap with completed, superseded and deferred requirements traced to tests, decisions and commits.
- A runnable offline demo, documented CLI and dashboard workflow, configuration and rollback instructions.
- A local evidence report with denominators, errors, uncertainty, coverage, missed solves, actual costs, overruns, exclusions and remaining blind spots.
- A concise answer to three questions. What can the system reliably predict today? Which approach was abandoned and why? What is the smallest new observation that would change the next decision?
