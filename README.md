# ProofSwarm

[![Proofs and dashboard](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/check.yml?query=branch%3Amain)
[![Erdős 1142 replay](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/bounded-1142.yml/badge.svg?branch=main)](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/bounded-1142.yml?query=branch%3Amain)
[![Mathlib checks](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/mathlib.yml/badge.svg?branch=main)](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/mathlib.yml?query=branch%3Amain)

ProofSwarm studies whether four AI agents can prove a theorem that a strong solo agent misses under the same budget. The agents share a research notebook, test ideas in Python and prove each other’s lemmas. Lean 4 checks the assembled proof.

**[Try the interactive demo](https://proofswarm-erdos-1142.mab8249.chatgpt.site/) · [Read the paper (PDF)](research/erdos1142/ProofSwarm.pdf) · [Inspect the Lean proof](research/erdos1142/Erdos1142.lean) · [Reproduce the result](research/erdos1142/)**

## The proof that separated the teams

On the bounded version of **Erdős 1142**, ProofSwarm finished in **49 minutes** using **28 calls and 794,085 reported tokens**. A persistent solo agent and four independent agents both stopped without a proof when they lacked the reserve for another round.

[![Open the Erdős 1142 demo to test a number and replay the proof. For 105, subtracting 2, 4, 8, 16, 32 and 64 gives six primes.](docs/demo/erdos1142.png)](https://proofswarm-erdos-1142.mab8249.chatgpt.site/)

Which integers greater than 2 and at most 2⁴⁴ give a prime every time you subtract a smaller positive power of two? Exactly **4, 7, 15, 21, 45, 75 and 105**. Mientka and Weitzenkamp proved this [bounded classification in 1969](https://github.com/google-deepmind/formal-conjectures/blob/9097e2f90e66d2f6244209cb1c07f7120d17ec53/FormalConjectures/ErdosProblems/1142.lean). The unrestricted question remains outside the scope of this proof.

One agent reduced the search to six ranges with 232,707 candidates and proved the four smaller ranges. A second agent handled the two largest with bit masks and a balanced search. **Both contributions mattered.** Lean found both lemmas in the compiled proof. Deleting either one broke the proof at the expected reference.

## How the methods compared

Each method attempted the same six selected theorems once. Each had up to one million reported tokens, 40 calls and six hours per theorem. The four-agent teams shared those limits across all four agents. All methods had the same model, Python tools and Lean feedback.

| Method | Verified proofs | Calls | Reported tokens | Total elapsed |
| --- | ---: | ---: | ---: | ---: |
| **ProofSwarm v3** | **5 / 6** | 125 | 3,355,581 | 2h 22m 38s |
| Persistent solo agent | 4 / 6 | 62 | 2,450,218 | 2h 12m 10s |
| Four independent agents | 4 / 6 | 143 | 3,724,731 | 3h 03m 25s |

All three methods solved MathOverflow 75792, graph conjecture 23, Erdős 1194 and Erdős 1195. None solved Erdős 867. Only the bounded Erdős 1142 result changed the ranking.

ProofSwarm used **37% more tokens than solo** overall. On the four shared successes, it finished faster than solo twice and used more tokens every time. It beat the independent team on both time and tokens on all four. These six cases demonstrate that cooperation can produce a proof with essential contributions from different agents. They leave open how often that advantage will recur.

Totals include unsuccessful assignments, verification time and cached input. Reported tokens do not measure dollar cost. [All 18 assignments (CSV)](research/erdos1142/panel.csv) · [Frozen protocol](docs/swarm-panel.md) · [Technical paper](research/erdos1142/ProofSwarm.pdf)

## Reproduce the result

With Git and Node.js 24.6 or later, check the paper’s tables and independently enumerate the remaining cases. These commands need no model account, private journals or npm packages.

```sh
git clone https://github.com/MasonEAX1337/ProofSwarm.git
cd ProofSwarm
node --test research/erdos1142/evidence.test.mjs
node research/erdos1142/evidence.mjs
```

To check the proof itself, follow the [Docker and Mathlib prerequisites](docs/mathlib.md#run-the-checker). Setup downloads several gigabytes. The replay runs in isolated workers without model calls.

```sh
npm ci
npm run mathlib:setup
npm run mathlib:build
node research/erdos1142/replay.ts
```

Expect seven checks to pass, including statement identity, two fresh proof checks, compiled dependencies and three deletion controls. The [reproduction guide](research/erdos1142/) explains how the annotated proof maps back to the archived bytes and which evidence remains private.

## How the swarm works

1. **Explore in parallel.** Four persistent agents start with different approaches to the same theorem. Each can change direction. There is no AI supervisor.
2. **Share the work.** Agents can publish findings, test conjectures in isolated Python workers and ask peers to prove precise intermediate statements. Lean checks that a proposed reduction would imply the original goal.
3. **Assemble and verify.** When every required lemma passes, the runner assembles the proof and checks the original statement and permitted axioms. A failed attempt returns diagnostics to the writers.
4. **Account for every attempt.** The runner charges all concurrent calls and preserves failures. A search ends with a replayable proof or a recorded reason for stopping.

[Agent prompts and shared notebook](server/campaign/swarm.ts) · [Architecture](docs/swarm.md) · [Scheduler](benchmarks/campaign/swarm.ts) · [Verification policy](docs/replication.md)

## Run the local workspace

After the setup above, start the dashboard with `npm run dev`. Open the [Proof workspace](http://127.0.0.1:3000/#workspace) and choose **Guided demo**. Select **Repair** to see Lean catch a misspelled reference. Once the corrected proof is **Verified twice**, choose **Apply repair** and **Export .lean**.

[Watch the workspace demo](docs/demo/proofswarm-demo.webm) · [Example proof](docs/demo/rectangle_area.lean) · [Workspace guide](docs/proof-workspace.md) · [Stable workspace release v1.5.0](https://github.com/MasonEAX1337/ProofSwarm/releases/tag/v1.5.0)

<details>
<summary>Campaign rehearsal and optional live research</summary>

Run a rehearsal on controls without calling a model. Open [Campaign](http://127.0.0.1:3000/#campaign) in the running dashboard to inspect the proposed work.

```sh
npm run doctor
npm run campaign -- preview --preset first
npm run campaign -- rehearse --preset first
```

Live research uses the [Codex CLI](https://developers.openai.com/codex/cli/) signed in with ChatGPT. Check the account with `codex login status`. There is no paid API fallback. Review the [research policy](AGENTS.md#autonomous-research-authority) before dispatch. Keep credentials and private journals local.

</details>

## Research history

The evaluated v3 solver is [frozen at e974b934](https://github.com/MasonEAX1337/ProofSwarm/tree/e974b934cca1581b898e0d109d2bd494609d9391). Earlier studies used different designs and problem sets. Their results are separate from the six-theorem comparison above.

| Research question | Evidence and protocols |
| --- | --- |
| How did earlier teams perform? | [15-problem comparison](docs/final-panel-results.md) · [Research history](docs/research-history.md) |
| Can an AI director recover a stalled proof? | [Erdős 395](docs/director.md#first-recovery-outcome) · [MathOverflow 486451](docs/director.md#recovery-continuation-results) · [Autonomous tool development](docs/tool-match.md) |
| When does more compute help? | [Sustained search](docs/capability.md) · [Three budgets](docs/scaling.md) · [Finite-path challenge](docs/trajectory-challenge.md) · [Predictive screening](docs/predictive-search.md) |
| Can agents reuse verified mathematics? | [Checked handoff](docs/checked-handoff.md) · [Three strategies](docs/comparison.md) · [Left to Solve](docs/left-to-solve-ladder.md) · [Selective cooperation](docs/selective.md) |
| When should a writer request help? | [Solo-first search](docs/solo-first.md) · [Specialist handoff](docs/specialist.md) · [Hindman recovery](docs/hindman.md) · [Lemma selection](docs/gap-selection.md) |
| How can the system abandon a bad idea? | [Counterexamples](docs/counterexamples.md) · [Structural alternatives](docs/pivot.md) · [Symbolic investigation](docs/director.md#symbolic-investigation) |

[Research roadmap](docs/autonomous-research-roadmap.md) · [Contributor guide](AGENTS.md) · [Commit history](https://github.com/MasonEAX1337/ProofSwarm/commits/main/) · [GitHub checks](https://github.com/MasonEAX1337/ProofSwarm/actions?query=branch%3Amain)
