# ProofSwarm

[![Check proofs and dashboard](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/check.yml/badge.svg?branch=codex%2Fautonomous-research)](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/check.yml?query=branch%3Acodex%2Fautonomous-research)
[![Check official Mathlib targets](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/mathlib.yml/badge.svg?branch=codex%2Fautonomous-research)](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/mathlib.yml?query=branch%3Acodex%2Fautonomous-research)

**Can a team of agents solve hard mathematical problems faster and with less compute than a strong single agent?**

ProofSwarm is a research system for finding proofs in Lean 4. The aim is to give it a scope and a budget, let it decide where more reasoning is worthwhile, and get back a proof that another machine can check or an account of why the search stopped.

[Research roadmap](docs/autonomous-research-roadmap.md) · [Scaling experiment](docs/scaling.md) · [Stable v1.5.0](https://github.com/MasonEAX1337/ProofSwarm/releases/tag/v1.5.0) · [Contributor guide](AGENTS.md)

**[Explore the bounded Erdős 1142 proof](https://proofswarm-erdos-1142.mab8249.chatgpt.site/)** · [Technical paper](research/erdos1142/ProofSwarm.pdf) · [Reproduce the result](research/erdos1142/) · [All 18 assignments](research/erdos1142/panel.csv)

The frozen v3 team solved five of six selected theorems. Solo and four independent writers each solved four. Only the 1969 classification through 2⁴⁴ separated the methods. Two writers supplied essential pieces of the Lean proof. ProofSwarm used 37% more reported tokens than solo overall. A single difference on this panel leaves the broader question open.

**[ProofSwarm v3](docs/swarm.md)** gives four persistent peers a shared research notebook. Each can test ideas in Python, exchange findings, prove a teammate’s lemma or finish the entire proof. The pilot compares them with one persistent writer and four independent writers under equal budgets. The [six-problem evaluation](docs/swarm-panel.md) keeps that architecture fixed and rotates the methods through every execution order. Inspect it with `npm run swarm-panel -- status`.

**[Final comparison results](docs/final-panel-results.md)** · Independent writers solved 6 of 15 problems, a persistent solo writer solved 5 and ProofSwarm solved 3. All 268 completed Lean checks replayed independently. Thirteen specialist calls produced one verified helper and no completed proof that used another writer’s mathematics. The small panel and two interruptions limit generalization. Solo remains the reference strategy.

**[ProofSwarm v2 development](docs/director.md)** · An AI research director selects which drafts to repair, which assumptions to challenge, when to ask for a lemma and when to stop. The [first recovery run](docs/director.md#first-recovery-outcome) solved Erdős 395 before a session interruption. The [continuation](docs/director.md#recovery-continuation-results) verified MathOverflow 486451 and left the hyperperfect case unsolved. Neither recovery demonstrated a required cross-writer lemma. Historical scores stay fixed.

[Autonomous tool development](docs/tool-match.md) lets the director write and run an isolated Python search, inspect its output and choose whether to revise the program, prove the result or ask a specialist. The same controller gives a persistent solo solver and an independent pair identical computational tools, Lean checks and budgets. Run `npm run tool-match -- status` to inspect the comparison.

[Selective cooperation](docs/selective.md) lets one persistent solver ask for a specialist while proposing a two-part proof. Once Lean accepts the reduction, the solver and specialist can tackle separate lemmas simultaneously under one budget. Run `npm run selective -- status` to inspect the matched pilot.

The director and writers can also request [bounded numerical experiments](docs/director.md#bounded-numerical-experiments). Two offline searches found no exception to the hyperperfect family through $10^{18}$. Run both locally with `npm run experiment -- benchmark`. The [structural investigation](docs/director.md#structural-investigation) generates and tests prime factor patterns with `npm run experiment -- structural`. Run [automatic candidate recovery](docs/director.md#automatic-candidate-recovery) with `npm run director -- structural recover` to recheck unfinished leads and generate an official Lean submission offline.

The [symbolic investigation](docs/director.md#symbolic-investigation) derives necessary conditions from bounded polynomial equations. It generates Lean proofs and checks them in isolated workers before the director can share a verified condition.

ProofSwarm can now [compare search methods offline](docs/director.md#automatic-strategy-evaluation) and choose a filter for compatible prime-factor searches within the work budget. Unsupported numerical requests return diagnostics.

## What should the next unit of compute buy?

Suppose three attempts at a theorem fail. One found a promising reduction, another proved a prerequisite, and the third hit a misspelled Mathlib name. A useful system would check whether the prerequisite closes the reduction, try the cheap name repair locally, and spend the next long reasoning session on the remaining mathematical gap.

That example describes the intended behavior. The project tests each decision separately so we can tell which ones actually help.

| Question | Evidence that would change the design |
| --- | --- |
| Does sustained reasoning unlock harder proofs? | A replayed proof appears after a smaller budget would have stopped the search. Replicate on new problem families. |
| When should the system continue, branch, or stop? | An adaptive policy solves more distinct problems under matched limits, including the cost of screening and failed attempts. |
| Does cooperation add anything beyond Lean feedback? | A second writer uses a checked fact from the first in a complete proof. Removing that dependency breaks the proof at the expected step. Then compare with a strong solo writer and independent parallel search. |
| Can a team save time and compute? | Compare time to first verified proof and total resources across **all** workers at matched success rates. Include coordination, verification, and unsolved cases. |

A verified proof establishes the formal statement. Establishing novelty also requires a search for prior work and independent mathematical review. The project has yet to establish a general advantage for cooperating agents.

## How much search is enough?

The [budget pilot](docs/scaling.md) gives each of three difficult PutnamBench development problems one fresh session at each of three allowances. Up to three writers work at once. They share one isolated Lean verification queue and keep their proof histories separate. This gives us a baseline for a later cooperation test.

| Profile | Sessions | Reported tokens per session | Calls | Time |
| --- | ---: | ---: | ---: | ---: |
| Small | 3 | 500,000 | 12 | 3 h |
| Standard | 3 | 1,000,000 | 24 | 6 h |
| Extended | 3 | 3,000,000 | 60 | 12 h |

These are ceilings. The policy stops on success, stalled progress, or insufficient reserves. Usage arrives after each call and can overshoot. We record total tokens, cached inputs, reasoning, elapsed time, and whether a smaller allowance could have funded the same sequence of attempts. A quick success in the largest profile tells us little about the value of extra compute.

The problems were selected after earlier failures. Nine sessions on three exposed families can reveal bottlenecks and guide the next experiment. They cannot establish a scaling law.

The [finite-path challenge](docs/trajectory-challenge.md) takes the next step on one structurally different theorem. It checks whether the search needs the larger allowance and which intermediate facts the final proof uses.

The [adaptive two-writer handoff](docs/checked-handoff.md#adaptive-handoff-on-putnam-1963-b6) demonstrated cooperation on one previously attempted development problem. One writer proved a lemma. A second writer received its checked statement and used it to complete the original proof. Independent replay confirmed the compiled dependency and deleting the lemma broke the proof at the expected step. The writers ran sequentially. A [matched comparison on new families](docs/autonomous-research-roadmap.md#t17t21--scientific-requirements) is still needed to measure speed, cost and solve rate.

The [three-strategy pilot](docs/comparison.md) completed an audited comparison on one fresh development family. ProofSwarm proposed a reduction and Lean checked it under an explicit assumption. A persistent solo writer, two independent parallel writers and a team sharing a verified lemma each paid for the same opening under equal limits. The ledger and archived checks replayed independently. One family establishes feasibility only.

The [Left to Solve comparison](docs/left-to-solve-ladder.md) tests automatic assembly from up to two independently checked lemmas against a persistent writer and independent parallel search. All three strategies start from the original theorem and pay for their own planning. [The roadmap](docs/autonomous-research-roadmap.md#next-decision--can-the-team-earn-its-cost-on-new-families) separates that engineering test from the evidence required to change the default strategy.

The [adaptive call allocator](docs/left-to-solve-ladder.md#adaptive-call-allocation) can review a completed assignment and show which writers would earn another turn within the same time and token limits. The [Erdős 358 comparison](docs/left-to-solve-ladder.md#prospective-erdős-358-comparison) tests this rule on one pinned theorem. It keeps the first six calls as a baseline and accounts for each additional wave separately.

The [solo-first strategy](docs/solo-first.md) uses Lean feedback to decide when a persistent writer should request help. A missing reference can trigger a single checked local edit. If progress stalls, the writer can ask up to two helpers to prove a verified reduction. Run `node --test tests/solo-first.test.ts` to exercise these decisions without inference. The strategy is experimental.

[Late delegation](docs/specialist.md) lets the controller isolate one missing lemma from a failed proof even after the planning window closes. Lean checks that the rest of the proof works and uses that assumption before a fresh writer receives the lemma. The controller also recovers clipped diagnostics and stops repeated ineffective submissions within each session.

In the [Hindman follow-up](docs/hindman.md#verified-recovery), a fresh specialist proved a missing lemma in two calls. ProofSwarm combined it with an argument recovered offline from a rejected submission. Removing either contribution broke the verified proof. The two sessions used 141,478 reported tokens in total. This known problem had already been attempted, and the run had no solo control.

The [lemma selection pilot](docs/gap-selection.md) asks whether the controller can choose a useful subproblem on a fresh theorem. It screens out likely restatements, checks the remaining proof in Lean and reserves time for a specialist and final verification. The [graph construction follow-up](docs/gap-selection.md#graph-construction-specialist) verified one of two missing lemmas. The original still needs the upper bound. Run `node --test tests/gap-selection.test.ts tests/paired-gaps.test.ts tests/graph-construction.test.ts` offline.

[Counterexample detection](docs/counterexamples.md) uses local bounds to search for failures of an arithmetic argument. Lean checks each example twice. The controller flags recurring arguments, reports any omitted hypotheses and can suggest a checked conditional reduction for a supported prime interval. The writer still has to prove its missing premise. Run `node --test tests/counterexamples.test.ts tests/exploration.test.ts tests/late-handoff.test.ts` offline.

## How a proof earns credit

1. **Select.** Fix the original statement, imports, toolchain, exposure history, policy and budget. Check that the statement loads and an incomplete proof fails.
2. **Search.** Reserve resources before dispatch. Return Lean diagnostics and checked signatures to the writer. Record what changed and why the controller continued or stopped.
3. **Verify.** Check the complete proof twice in fresh isolated workers. Check the statement and allowed axioms. Keep intermediate facts separate from complete results.
4. **Replay.** Reconstruct the run from its ledger. For the budget pilot, check the exact saved file independently, confirm that removing its proof fails, and recheck the proof in the upstream declaration.

A correctly audited stop is useful evidence about the search. It earns zero solved theorems. [Verification and review guide](docs/replication.md)

## Run it

This branch contains the research system and the local workspace. For the stable workspace alone, use the [v1.5.0 release](https://github.com/MasonEAX1337/ProofSwarm/tree/v1.5.0). The checks below use no live model calls.

With Node.js 24.6+ and Git, run the controller tests with simulated writers.

```sh
git clone --branch codex/autonomous-research https://github.com/MasonEAX1337/ProofSwarm.git
cd ProofSwarm
npm ci
node --test tests/capability.test.ts tests/scaling.test.ts
```

For real Lean checks, install curl, Python 3 and Docker. Start Docker Desktop with Linux containers on macOS. On Linux also install elan. The [Mathlib setup](docs/mathlib.md#run-the-checker) downloads several gigabytes. The [original tactic benchmark](docs/research-history.md#run-it) uses a separate Lean Std installation.

```sh
npm run mathlib:setup
npm run mathlib:build
npm run doctor
npm run campaign -- preview --preset first
npm run campaign -- rehearse --preset first
npm run dev
```

Open [Campaign](http://127.0.0.1:3000/#campaign) to inspect the proposed work. Rehearsals exercise the machinery on controls. A fresh clone has no private journals, so it cannot reconstruct the historical pilot. On the original checkout, `npm run scaling -- status` reads the live ledger without starting a writer.

## First verified export

For a hands-on introduction, open the [Proof workspace](http://127.0.0.1:3000/#workspace) and select **Guided demo**. Choose **Repair** to see why Lean rejected `Nat.mul_com`. Inspect the change to `Nat.mul_comm`, wait for **Verified twice**, then choose **Apply repair** and **Export .lean**.

[Watch the guided demo](docs/demo/proofswarm-demo.webm) · [Download the example](docs/demo/rectangle_area.lean) · [Workspace guide](docs/proof-workspace.md)

![Lean reports an unknown reference and ProofSwarm shows the checked replacement](docs/demo/workspace.png)

Run `npm run demo:check` to check the bundled proof or pass the downloaded file with `npm run demo:check -- "$HOME/Downloads/rectangle_area.lean"`.

## Optional Codex execution

Live research uses a [Codex CLI](https://developers.openai.com/codex/cli/) signed in with ChatGPT. Check the account type with `codex login status`. When you delegate a research objective, the [autonomous research policy](AGENTS.md#autonomous-research-authority) lets the agent choose and record bounded experiments, run them and audit the results without repeated approval prompts. Your scope, spending limits and stop instructions take precedence. There is no paid API fallback. Keep the dashboard on loopback and review exports before sharing. Generated proofs, credentials, research journals and private results stay local.

## Explore the research

| Area | Protocol | Implementation |
| --- | --- | --- |
| Autonomous selection and coordinated proof attempts | [Campaign roadmap](docs/autonomous-research-roadmap.md) | [Controller](server/campaign/controller.ts) · [Ledger](server/forecast/ledger.ts) |
| Sustained search and budget comparisons | [Capability](docs/capability.md) · [Scaling](docs/scaling.md) | [Search loop](server/campaign/capability.ts) · [Parallel runs](server/campaign/scaling.ts) |
| Autonomous decomposition and matched search | [Three strategies](docs/comparison.md) | [Split detection](server/campaign/decomposition.ts) · [Comparison](server/campaign/comparison.ts) · [Replay](benchmarks/campaign/comparison-replay.ts) |
| Recovery from a stalled approach | [Structural alternatives](docs/pivot.md) | [Decision rule](server/campaign/pivot.ts) · [Lean controls](benchmarks/campaign/pivot.ts) |
| Checked dependencies and transfer | [Cooperation test](docs/checked-handoff.md) | [Handoff](server/campaign/handoff.ts) · [Transfer](server/campaign/transfer.ts) · [Lemmas](server/lemmas.ts) |
| Screening, repair and allocation | [Predictive search](docs/predictive-search.md) · [Earlier experiments](docs/research-history.md) | [Scheduler](server/search.ts) · [Repair](server/workspace/check.ts) |
| Reproduction | [Evidence and limitations](docs/research.md) · [Review](docs/replication.md) | [Isolated workers](server/mathlib.ts) · [Benchmark checks](benchmarks/minif2f/verify.ts) |

[Research commits](https://github.com/MasonEAX1337/ProofSwarm/commits/codex/autonomous-research/) · [Research CI](https://github.com/MasonEAX1337/ProofSwarm/actions?query=branch%3Acodex%2Fautonomous-research) · [Earlier controlled-search branch](https://github.com/MasonEAX1337/ProofSwarm/tree/research/controlled-search)
