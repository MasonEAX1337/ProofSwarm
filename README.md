# ProofSwarm

[![Check proofs and dashboard](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/check.yml/badge.svg?branch=codex%2Fautonomous-research)](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/check.yml?query=branch%3Acodex%2Fautonomous-research)
[![Check official Mathlib targets](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/mathlib.yml/badge.svg?branch=codex%2Fautonomous-research)](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/mathlib.yml?query=branch%3Acodex%2Fautonomous-research)

## Autonomous research · feature branch

Open [Campaign](http://127.0.0.1:3000/#campaign) after starting this checkout. Preview the eligible public theorem pool, inspect the proposed goal, and see which branches fit the shared allowance. Each live campaign ends with a local ledger, a replayable result or an explicit failure, and a record of what changed after Lean feedback. The [roadmap and runbook](docs/autonomous-research-roadmap.md#c1--one-complete-autonomous-campaign) distinguish an audited stop from a verified theorem.

Use the same prerequisites as the stable workspace below. For a new research checkout, clone the `codex/autonomous-research` branch and follow the setup commands from `npm ci` onward. With a pinned installation, these checks send no prompts.

```sh
npm run campaign -- preview --preset first
npm run campaign -- rehearse --preset first
```

The [capability campaign](docs/capability.md) tests sustained extra-high reasoning on an earlier hard failure. It selects from the audited development ledger, exposes only the pinned statement to the writer, and sends errors and checked Mathlib signatures back through a bounded repair loop. Check the local state with `npm run capability -- status`. The [offline recovery route](docs/capability.md#retrospective-recovery-from-archived-rejections) can repair an archived attempt and expose the checked source on the campaign page after independent replay.

The [checked helper experiment](docs/autonomous-research-roadmap.md#c2-operator-runbook) tests whether one verified prerequisite changes a different writer's complete proof. The campaign page displays its own checks, budget and verdict separately. Inspect a recorded experiment with `npm run transfer -- audit`.

A fresh checkout has no private history. Reconcile prior exposure before evaluating a new target. Never use another checkout or another data directory to renew a consumed allowance.

## Stable workspace

**Proof workspace · [v1.5.0](https://github.com/MasonEAX1337/ProofSwarm/releases/tag/v1.5.0) · [Product guide](docs/proof-workspace.md)**

Bring a standalone arithmetic theorem to Lean, repair a broken Mathlib reference, inspect the diff and export the checked file. The local workflow requires no model account or research data.

[Watch the guided demo](docs/demo/proofswarm-demo.webm) · [Download the verified example](docs/demo/rectangle_area.lean) · [Inspect the verifier](server/workspace/check.ts)

![ProofSwarm shows Lean’s error for Nat.mul_com and a twice-verified repair using Nat.mul_comm](docs/demo/workspace.png)

## First verified export

Use Node 24.6+, Git, curl, Python 3 and Docker. On macOS start Docker Desktop with Linux containers. On Linux install elan. See the [verifier prerequisites](docs/mathlib.md#run-the-checker) for storage and platform requirements.

```sh
git clone --branch v1.5.0 https://github.com/MasonEAX1337/ProofSwarm.git
cd ProofSwarm
npm ci
npm run mathlib:setup
npm run mathlib:build
npm run doctor
npm run dev
```

Setup downloads several gigabytes. Skip the setup and image build when this checkout already has the pinned verifier. Doctor checks the daemon and imports Mathlib inside the actual isolated Lean worker. The separate Std tools and Codex are optional.

1. Open [Proof workspace](http://127.0.0.1:3000/#workspace) and select **Guided demo**.
2. Select **Repair**. Compare the compiler error for `Nat.mul_com` with the suggested `Nat.mul_comm`. Wait for **Verified twice**.
3. Choose **Apply repair** and **Export .lean**. Save the file as `rectangle_area.lean`.
4. In another terminal at the repository root, run the following command with your download path. Omitting the path checks the bundled file.

```sh
npm run demo:check -- "$HOME/Downloads/rectangle_area.lean"
```

Expect `'rectangle_area' does not depend on any axioms`. The tool compares the exact bytes before starting a fresh worker. **Save timing** downloads local demo steps and elapsed time, including the first export request. These timings contain no proof text and stay on this device.

## Search your saved theorems

Choose **New theorem** to import your own draft or a verified export. **History** lets you compare and restore versions. **Budgeted search** runs up to 12 drafts under one allowance. Local checks come first. The optional ChatGPT writer requires explicit consent. Recheck any successful proof before applying it, even if the queue only partly succeeded.

See [supported theorems](docs/proof-workspace.md#bring-a-theorem) and [how to audit a search record](docs/proof-workspace.md#audit-a-search-record).

## Research

[Autonomous research roadmap](docs/autonomous-research-roadmap.md) · The first milestone is one campaign that selects a pinned theorem, coordinates proof attempts under a shared budget and returns a verified proof or an audited explanation of why it stopped.

ProofSwarm runs competing proof strategies in parallel, uses Lean 4 to check their work, and reallocates attempts using a UCB1 scheduler. The research question is whether sharing verified lemmas and failed attempts helps a team solve more theorems under the same attempt limit.

**[Latest research](https://github.com/MasonEAX1337/ProofSwarm/tree/research/controlled-search)** · [Predictive search specification](docs/predictive-search-roadmap.md) · [Research commits](https://github.com/MasonEAX1337/ProofSwarm/commits/research/controlled-search/) · [Research CI checks](https://github.com/MasonEAX1337/ProofSwarm/actions?query=branch%3Aresearch%2Fcontrolled-search) · [Stable release](https://github.com/MasonEAX1337/ProofSwarm/releases/tag/v1.5.0)

## Proof repair experiments

Can Lean fix an unknown theorem reference before another writer call? [Phase 16](docs/type-aware-retrieval.md) tries retrieved lemmas in the original proof context. A repair earns credit only when the complete theorem passes two independent checks. Whole-proof repair remains the default.

With the [pinned Mathlib environment](docs/mathlib.md) ready, run `node benchmarks/minif2f/phase16.ts controls` to try the matcher on synthetic examples without model calls.

| Question | Experiments |
| --- | --- |
| Which failures deserve another attempt? | [8 · Repair priority](docs/repair-priority.md) · [9 · Flexible budgets](docs/adaptive-repairs.md) |
| Should the next attempt tackle a new problem? | [10 · Diagnostic signals](docs/diagnostic-choice.md) · [11 · Lean proof progress](docs/proof-progress.md) |
| How much of a failed proof should change? | [12 · Local lemma edits](docs/targeted-repair.md) · [13 · Compiler locations](docs/diagnostic-repair.md) · [14 · Choosing the edit scope](docs/hybrid-repair.md) |
| Which Mathlib lemmas fit the failed step? | [15 · Checked names and signatures](docs/mathlib-retrieval.md) · [16 · Type-aware repair](docs/type-aware-retrieval.md) |

[Inspect the scheduler](server/search.ts) · [Read the experiment](benchmarks/README.md) · [Check a Lean proof](lean/Replay.lean)

## Contest benchmark · Research branch

The [Phase 1 guide](docs/contest-benchmark.md) explains how to reproduce the 80-problem miniF2F subset and check proofs in isolated Lean workers. There are 32 development problems and 48 held-out problems across eight groups. Ten induction problems support separate base and step proofs. Run `npm run panel -- fetch` and `npm run panel -- inspect` after installing dependencies. These commands make no model calls.

The [Phase 2 comparison](docs/paired-comparison.md) tests whether sharing a failed proof and its Lean diagnostic helps more than starting fresh. Both strategies start from the same first attempt and have the same resource limits. A separate two-writer test splits induction proofs into base and step cases. Run `node benchmarks/minif2f/phase2.ts rehearse` after fetching the panel for an offline demonstration.

The [Phase 3 study](docs/contest-confirmation.md) selects 78 new contest, algebra and number theory problems outside the original panel. It measures how often the two strategies produce different verified outcomes and stops when the evidence threshold is reached or becomes impossible to reach. Run `node benchmarks/minif2f/phase3.ts rehearse` for a synthetic comparison with no model calls or `node benchmarks/minif2f/planning.ts` to estimate sample sizes for a future study.

The [Phase 4 effort comparison](docs/effort-comparison.md) tests whether to keep the same writer or hand a rejected proof to a new one. It compares both strategies with a blind retry at two reasoning settings across miniF2F and PutnamBench. The [offline rehearsal](docs/effort-comparison.md#running-the-checks) uses synthetic proposals.

The [Phase 5 adaptive escalation study](docs/adaptive-escalation.md) starts each fresh Putnam problem at medium effort. When Lean rejects a proof, it compares three repairs of the same failure and measures the added cost per verified problem.

The [Phase 6 protocol](docs/three-stage-escalation.md) tests whether a stricter submission format gets more attempts to Lean. It then compares medium and extra-high reviewers on the same problems after two rejected medium proofs.

The [Phase 7 difficulty screen](docs/difficulty-screening.md) records whether a writer has a complete mathematical route. It tests whether that rating predicts a later verified proof and measures how many proofs each proposed skip would lose. The rule stays in shadow. Run `node benchmarks/minif2f/difficulty-priority.ts demo` to preview a repair queue without model calls.

## Predictive search · Research branch

Run `node benchmarks/forecast/cli.ts demo` after installing dependencies, or open **Forecast** on the local dashboard to try a capped queue. The [operator guide](docs/predictive-search.md) explains target screening, budget receipts, historical replay and rollback. The [v1.1–v1.5 roadmap](docs/predictive-search-roadmap.md) tracks the implementation and evidence gates. Predictions default to unknown and the experimental scheduler stays in shadow.

## v1.0 · Reproducible proof review

[Prepare a blinded set of certificates](docs/replication.md#reviewing-a-complete-set), verify its digest and replay it locally without model calls. The reviewer sees the exact Lean proofs and pinned targets. The owner keeps the assignment index, matches the replay receipts to every credited run and can reproduce the paired estimates from the full journal. Linux CI exercises this workflow with a known power-series reference.

The version identifies the software release. It makes no claim of independent scientific replication, mathematical novelty or better performance from a team. See [what each comparison measures](docs/research.md). Before a memory comparison, [check retrieval coverage](benchmarks/team/README.md#check-that-memory-can-change-a-prompt) offline.

## v0.8 · Training and reusing a checked library

The [memory experiment](benchmarks/team/README.md#auditing-the-paired-training-set) freezes verified training facts before any evaluation. Every warm run receives a new copy, and the worker rechecks the complete dependency chain before including a lemma. The audit reconstructs the ordered retrieval, including misses, and compares the results against cold starts. A restored lemma only earns reuse credit if a verified proof fails a relevant deletion check.

## v0.7 · Comparing specialist schedules

The [five-arm study](benchmarks/team/README.md) separates private histories, shared diagnostics, collaborative planning and adaptive branch allocation. Its primary comparison holds the graph rules and rewards fixed and changes how the next branch is selected. Each completed panel can be audited for assignments, decisions, helper receipts and proof replays. The [budget breakdown](benchmarks/team/README.md#where-the-budget-went) reports how many proposals reached the final theorem.

## v0.6 · Budgeted proof planning

The [planner](server/decomposition.ts) proposes a dependency graph of closed propositions. A six-attempt search can plan at most four helper steps because planning and final synthesis each need a slot. The schema and prompt share this limit. ProofSwarm rejects cycles, unreachable steps and direct repetitions of the target. A failed prerequisite blocks its descendants. The [specialist experiments](benchmarks/team/README.md) count invalid plans, failed steps and any blocked descendants alongside final outcomes.

## v0.5 · Checked supporting lemmas

[Helper verification](server/lemmas.ts) checks each proposed fact against the pinned module, verifies its dependencies and reads Lean’s axiom report. The final script includes the checked proofs as local declarations. Only acceptance by the upstream checker solves a target. Removing a helper must break a relevant reference before the run earns reuse credit.

Run `node verifier/official/helpers.ts` after [Mathlib setup](docs/mathlib.md) to reproduce the [known power-series examples](docs/research.md#reproducing-the-engineering-checks) without inference. The [specialist runner](benchmarks/team/README.md) supplies the experimental planner and search arms.

## v0.4 · Controlled diagnostics comparison

The [controlled study](benchmarks/study/README.md) measures sharing failed attempts and diagnostics. Its pilot and comparison have separate budgets, journals and approval gates. On the local dashboard, choose **Experiments → Local session** to see counters for any journals present. Dashboard session exports exclude study data.

The [specialist runner](benchmarks/team/README.md) adds dependency planning, verified Mathlib helpers, an optional SQLite library and five search arms. Its serial decisions differ from the frozen three-arm protocol. Keep results from the two designs separate.

The report accounts for all 72 scheduled runs, including reviewed interruptions and any missing usage. A second calculation checks the paired estimates by enumerating every stratified resample. Use the [replay guide](docs/replication.md) to reconcile accepted proofs with the full run count. Study records stay local.

See the [milestone evidence and remaining evaluations](docs/research.md) for the scope of each experiment.

## v0.3.1 · Docker Desktop on macOS

The dashboard and Codex CLI run natively on the Mac. Docker provisions separate Linux Lean toolchains for [Std proof generation](docs/proof-repair.md) and [official Mathlib checks](docs/mathlib.md). Generated proofs still run in network-disabled, non-root containers with read-only inputs. Linux CI retains the existing elan and bind-mount workflow.

Start Docker Desktop and follow [Run it](#run-it). For official targets, run `npm run mathlib:setup`, `npm run mathlib:build` and `npm run mathlib:check`. Use **Settings → Refresh connections** after setup.

## v0.3 · Left to Solve and Mathlib

ProofSwarm now runs the official Left to Solve checker in isolated Docker containers. The pinned index supports **3,697 research targets**. Two reference proofs have passed the Lean 4.33.1 kernel, statement guard and axiom audit.

| Check | Result |
|---|---|
| [Prime witnesses, OEIS A119591](verifier/official/proofs/OeisA119591.conjecture.R1.H1.lean) | Reproduces the solved step for 2 ≤ n ≤ 19 with Mathlib’s `Nat.Prime`. The full conjecture remains open. |
| [Power series, OEIS A158110](verifier/official/proofs/OeisA158110.a_0.lean) | Proves a catalogue warmup directly against the imported declaration. |
| Incomplete warmup | Lean rejects the missing proof with an unsolved goal. |

In the [recorded search](https://github.com/MasonEAX1337/ProofSwarm/actions/runs/48921004326), Lean rejected two incomplete sets of prime witnesses. The third distinct candidate covered all 18 inputs and matched the reviewed proof byte for byte. No model calls were used.

**Try it without a model.** After starting the dashboard, open **Problems → Mathlib · Left to Solve → Reference proofs**. Inspect the proof, download its Lean source and compare the checker output with the linked CI run. To search the full pinned index, run `npm run mathlib:lint` and refresh Settings. Running a fresh check requires the [Mathlib setup](docs/mathlib.md).

[Reproduce the checks](docs/mathlib.md) · [Inspect the worker](server/mathlib.ts) · [Recorded checker verdicts](benchmarks/mathlib.json)

## v0.2 · Proof generation and repair

Workers can now write multiline Lean tactic proofs, inspect the compiler's response and revise a failed attempt. Each generated proof runs inside a disposable Docker container. The dashboard links revisions to their failed attempts and exports the verified Lean file.

**Try the [product expansion example](lean/Product.lean).** In New run choose Product expansion, Local proof repair, Single agent and two attempts. Lean first reports the remaining goal after a distributive rewrite. The worker reuses the suggested simplification and adds `omega` to finish the arithmetic. Open the run and expand both attempts to compare them.

[Setup and verification](docs/proof-repair.md) · [Recorded repair trials](benchmarks/repair.json) · [Original benchmark](benchmarks/README.md)

The [local repair experiment](benchmarks/repair.json) solved all eight development tasks under both policies. Independent workers used 36 attempts and adaptive workers used 33. The difference came entirely from PS105. This is a deterministic test of a small, known suite. No live Codex results are included.

## Original fixed-tactic experiment

Both policies solved the same six of eight tasks. Adaptive search needed **60 attempts instead of 66**. All six saved attempts came from two finite problems where sharing previous failures moved the successful tactic earlier.

| Local portfolio | Verified tasks | Attempts | Exact repeats | Cross-branch lemma supplies |
|---|---:|---:|---:|---:|
| Independent | 6/8 | 66 | 4 | 0 |
| Adaptive | 6/8 | 60 | 0 | 9 |

Three worker slots, nine attempts per policy per task, and a deterministic tactic library. This small development set cannot isolate the effect of UCB1 or establish any savings in model usage. The optional Codex adapter has been tested with an offline CLI fixture and real Lean diagnostics. The original cloud trial stopped at a ChatGPT authentication error. These benchmark traces contain no live model results.

![Recorded benchmark dashboard showing 12 successful runs across two policies, a proof search tree, and the latest Lean checks](docs/benchmark.png)

The dashboard counts each successful run. The 12 successes above represent six tasks solved by both policies.

## Run it

Use Node.js 24.6+ and [elan](https://github.com/leanprover/elan) for the local tactic suite. Start Docker Desktop on macOS or a local Docker daemon on Linux for generated proofs. In this folder run

```sh
elan toolchain install leanprover/lean4:v4.19.0
npm ci
# For the v0.2 engines with Docker running
npm run verifier:build
npm test
npm run dev
```

Open [localhost:3000](http://localhost:3000). The dev command builds the UI and starts one Node process. After a build, use `npm start`. To use a standalone Lean installation, set `LEAN_BIN` to the absolute path of the 4.19.0 executable. The runner also detects the unpacked Linux distribution in `~/.local/lean-4.19.0-linux`. The original local suite runs without Mathlib. Without Docker you can skip the image build and use the original tactic engines. Tests skip integrations whose tools are missing. CI requires Docker.

On macOS, run Node and Codex directly on the Mac. The [Std build](docs/proof-repair.md) downloads a checksummed Linux Lean 4.19.0 release inside Docker. The separate [Mathlib setup](docs/mathlib.md) provisions Linux Lean 4.33.1 and its compiled dependencies in a Docker volume. Neither worker needs a Mac filesystem share or Codex credentials.

### Three-minute tour

1. Change **Demo session** to **Benchmark**. The demo is entirely illustrative, including identifiers, activity and charts. Benchmark is a frozen, measured local experiment. Open **Experiments** to see the two policies side by side.
2. Choose **New run → Prime witnesses for 2 through 19 → Local tactics → Adaptive swarm**. Keep three workers and nine attempts. Click a leaf of the graph to see what Lean checked. Open **Proof library**, select the result and save the Lean file.
3. Compare the policies on **Doubling by recursion** with the same attempt cap. Inspect who supplied the supporting lemma. Use **Export JSON** for the raw attempts. Session data is in `.data/research.sqlite` and survives restarts.
4. In **Problems** select **Left to Solve**. Search A119591, open the record and follow a local target or export the research packet. The live search reads up to 20 open catalogue results per query. The local suite works offline.

## Comparing the local and official prime proofs

[OEIS A119591](https://lefttosolve.com/p/OeisA119591.conjecture) asks whether for every integer n ≥ 2 there exists k > 0 with 2nᵏ − 1 prime. The catalogue marks reduction **OeisA119591.conjecture.R1.H1** as solved. It restricts n to 2 through 19. ProofSwarm reproduces that finite step with a local divisor-based definition of primality.

[Certificate generator](server/witness.ts) searches bounded exponents and proposes trial-division certificates. [Prime.lean](lean/Prime.lean) proves that checking divisors below a bound whose square exceeds the candidate suffices. Lean rechecks each integer witness and uses arithmetic to close the remaining range. For n = 14 it verifies k = 4 and prime 76,831. The included [Replay.lean](lean/Replay.lean) is independently checkable.

```sh
lean lean/Replay.lean
```

Its axiom report lists propext, Classical.choice and Quot.sound. This is a replay of an existing result. The full conjecture remains outside this local proof. The [Mathlib version](verifier/official/proofs/OeisA119591.conjecture.R1.H1.lean) checks the same step against the actual upstream statement. The upstream [contribution guide](https://github.com/lefttosolve2/open-math-agents/blob/main/CONTRIBUTING.md) requires the official pinned statement and checker for acceptance. The catalogue adapter only reads public data. No claims, telemetry, submissions or automatic pull requests. The other source-linked exercises are smaller, explicitly scoped subproblems.

## Reproduce the benchmark

Run `npm run benchmark` to generate a timestamped JSON trace under `.data/`. The dashboard's Benchmark view reads [the checked-in trace](benchmarks/local.json), so rerunning the CLI leaves it unchanged. See [experiment notes](benchmarks/README.md) for methods, limitations and a follow-up study.

## Optional Codex execution

Use a current [Codex CLI](https://developers.openai.com/codex/cli/) supporting `exec --json --ignore-user-config --ephemeral --output-schema`. Sign in with ChatGPT on the machine running the server and confirm the login type.

```sh
codex login
codex login status
```

Use **Settings → Refresh connections** and select **Codex proof generation** in New run. Start with one worker and one attempt to check access. The app checks the login type again before each call, removes common API-key and provider override variables, forces ChatGPT authentication and the OpenAI provider, and has no API fallback. Model access, usage limits and additional usage billing depend on your account settings. No specific model entitlement is assumed. To pin a model supported by your account, set `PROOFSWARM_MODEL` before starting the process. Otherwise the CLI selects its default.

A worker is a fresh read-only CLI process. In **Codex tactic selection**, the [selector](skills/proof-search.md) returns action IDs from a trusted menu. In **Codex proof generation**, the [writer](skills/proof-generation.md) returns a tactic body and a short note. The runner fixes the theorem and passes the latest relevant diagnostic to the next worker. This mode requires Docker. Model calls consume allowance. An attempt cap bounds invocations, not tokens, internal tool calls or money. Token totals include reported input and output. Missing usage is flagged. A pause or stop drains already reserved work. Resume is manual and keeps the same cap. Errors and interrupted calls consume their reserved slots. If the cap has been reached, a fresh run is necessary.

For a full model experiment, `npm run benchmark -- --codex` opts into up to **144 CLI calls** at default limits. Set `ATTEMPTS` from 1 to 30 to change the per-policy, per-problem cap. The CLI stops on a provider error and saves a partial trace. The interactive dashboard supports resume.

## Architecture

```mermaid
flowchart LR
    UI[React dashboard] --> Runner[Node.js runner]
    Runner --> Allocator[Round robin or UCB1]
    Allocator --> Workers[Concurrent workers]
    Workers -->|Fixed menu| Lean[Lean 4 and axiom audit]
    Workers -->|Generated proof| Docker[Isolated Lean 4 and axiom audit]
    Workers -->|Pinned theorem| Official[Left to Solve checker and Mathlib]
    Official -->|Verdict and axiom audit| Runner
    Docker -->|Diagnostics and revisions| Runner
    Lean -->|Results and feedback| Runner
    Runner -->|Checkpoints| DB[(SQLite)]
    Runner -->|Read only| Catalog[Left to Solve catalogue]
```

## Implementation

- [Runner](server/runner.ts) reserves batches before launching workers with Promise.all. Each round reads a snapshot so completion order does not leak information across concurrent proposals. Up to five workers run on one machine.
- [Search](server/search.ts) implements round-robin allocation and UCB1 with virtual visits. Independent strategies see private histories. Adaptive strategies see shared outcomes and deduplicate local proposals. Only checked lemmas can enter a later proof.
- [Host verification](server/adapters.ts) is limited to trusted declarations and fixed tactics. [Generated proofs](server/proofs.ts) run in Docker using either the [Lean Std verifier](server/container.ts) or the [official Mathlib worker](server/mathlib.ts). Never run unreviewed exports on your host.
- [Server](server/index.ts) checkpoints run snapshots in SQLite. On restart an in-flight batch becomes paused and its unfinished attempts are marked interrupted. A paired run executes independent then adaptive. If interrupted, resume each remaining run manually.
- [Dashboard](src/main.tsx) uses React, SVG and Vite. A graph displays the latest three attempts per branch. Click the strategy for all attempts or the root for the whole run. Verified proofs count solved runs, including repetitions. Solve rate excludes paused, stopped and active runs.

This is a single-user lab. Keep the HTTP server on loopback or behind an owner-only authenticated proxy. It has no multi-user authentication. Publish scrubbed benchmark data separately from the runner. Review exports before sharing. Logs, notes, problem text and local identifiers can appear in them.
