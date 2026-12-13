# Phase 1 · A benchmark for verified proof search

Can one small, fixed-budget writer produce both verified proofs and checked failures on a diverse sample? A useful development set needs room for improvement and enough successes to measure. The unit of success is a completed statement checked by Lean. Each problem counts at most once, regardless of attempts or helpers.

## Reproduce the benchmark without a model

Use Node 24.6 or newer and curl. Start at the repository root and install the dependencies once with `npm ci`. Only the last command below requires the [pinned Mathlib setup and Docker build](mathlib.md#run-the-checker).

```sh
npm run panel -- fetch
npm run panel -- inspect
node benchmarks/minif2f/boundaries.ts
npm run panel -- development
node benchmarks/minif2f/calibration.ts rehearse
npm run panel -- check
```

- `fetch` gets four files from an exact source revision and checks their SHA-256 digests before saving them under `.data/phase1/upstream`. Existing changed files cause an error. `inspect` recomputes the split offline and compares it with the [public commitment](../benchmarks/minif2f/panel.lock.json).
- `boundaries.ts` cross-checks all 80 headers against their source lines, checks all 3,160 pairs for conflicts and tests access to both splits. Expect 32 development packets and 48 refusals. No proof reaches Lean during these access checks.
- `check` elaborates 80 proposition definitions and ten induction bridges. It runs four synthetic controls in fresh containers. A direct proof and a complete staged proof must pass. Two incomplete proofs must fail with unsolved goals. This command never tries a solution to a selected exercise.
- `development` lists only the 32 development IDs. `rehearse` exercises synthetic stopping and ledger logic with zero provider calls. Neither operation requires Docker.
- `node benchmarks/minif2f/screen.ts` is an optional, separate Lean-only screen. It tries one fixed script on the first chosen development item in each group. It prints private results. Store them under `.data`.

## Source and selection

We chose [Google DeepMind’s Lean 4 miniF2F revision](https://github.com/google-deepmind/miniF2F/tree/f0a20e14c1eeccd859d51bb4c2b3ee487889c303) for its standalone exercises, contest origins and existing validation and test split. Source files and the [Apache 2.0 license](https://github.com/google-deepmind/miniF2F/blob/f0a20e14c1eeccd859d51bb4c2b3ee487889c303/LICENSE) stay in the local cache. The alternative [LeanDojo](https://github.com/lean-dojo/LeanDojo) supports mining theorems and proofs from Lean projects. A Mathlib-derived set would need a restricted environment for each target to exclude the theorem and later declarations that depend on it. Importing all of Mathlib in that design risks supplying the solution.

| Source group | Development from Valid | Held out from Test | Difficulty proxy |
|---|---:|---:|---|
| Mathd algebra | 4 | 6 | Foundation |
| Mathd number theory | 4 | 6 | Foundation |
| AMC | 4 | 6 | Contest |
| AIME | 4 | 6 | Advanced |
| IMO | 4 | 6 | Advanced |
| Algebra | 4 | 6 | Contest |
| Number theory | 4 | 6 | Contest |
| Induction | 4 | 6 | Contest |
| **Total** | **32** | **48** | |

The 20 foundation, 40 contest and 20 advanced labels approximate source difficulty. They imply no calibrated success rate. The [selection code](../benchmarks/minif2f/panel.ts) uses only source declarations and the fixed seed `proofswarm-mini-v1`. It examines 256 Valid headers including 12 qualified variants, plus 244 Test headers. It excludes the 12 variants, five unsupported Valid headers, two nonstandard Test declarations and two Test induction headers without an initial natural-number binder. A source proof must consist solely of the bare placeholder. No proof body, commentary, worked example, upstream identifier or source difficulty label enters a writer packet.

For each group in reverse declaration order, the selector ranks IDs by SHA-256 and fills Test first and then Valid. It excludes repeated problem families, multipart and alternate exam variants, identical propositions and near-identical symbolic templates. The latter screen normalizes whitespace, simple variable names and numerals, then rejects edit distance at most 10% of the longer normalized string. The lock covers source hashes, versions, rules, both ordered split commitments and counts. Any incompatible replacement needs a new version. These controls cannot detect every mathematical equivalence or exclude model pretraining exposure.

## What Lean checks

ProofSwarm adapts the exercise statements to Lean 4.33.1. It retains the conjectured expression in `answer(x)` as `(x)`, skips unsupported syntax and imports Mathlib without importing miniF2F. It keeps the source scope for each split. This is a local benchmark with its own verification receipts. It does not produce official leaderboard scores, evidence of mathematical novelty or Left to Solve submissions.

Choose an ID from `development`. The first command below prints the solution-free packet. The second accepts the indicated private JSON file and checks the proposed tactic block in the [Mathlib worker](../benchmarks/minif2f/worker.sh).

```sh
npm run panel -- packet "$id"
npm run panel -- verify "$id" .data/phase1/submission.json
```

| JSON shape | Meaning |
|---|---|
| `{"kind":"direct","proof":"skip"}` | Try a tactic body against the fixed declaration. Here `skip` deliberately leaves a goal. |
| `{"kind":"base","proof":"simp [PSFamily]"}` | Check `PSFamily 0` for a staged development exercise. |
| `{"kind":"step","proof":"intro n ih"}` | Check `∀ n : ℕ, PSFamily n → PSFamily (n + 1)`. The introduction alone is incomplete. |
| `{"kind":"combine","base":"…","step":"…"}` | Replace both example strings with the actual tactic bodies. Recheck both local proofs and apply the fixed induction rule to the original proposition. |

Ten induction exercises support this route, four for development and six held out. `PSFamily n` quantifies any other binders over the original conclusion. The preflight checks only that the two hypothetical helpers imply the original proposition. An actual final submission must supply both proofs. A checked helper has `ok: true` and `solved: false`. Only a complete accepted proof earns `solved: true`. No claim about cross-problem reuse follows from this construction.

The worker runs as a non-root user in a fresh, network-disabled, read-only Docker container with two CPUs, 4 GiB of memory and a temporary workspace. It checks the toolchain, project revision and Mathlib revision. The harness controls imports, declarations and final target, filters tactic text and validates the axiom report at the expected source position. A missing audit, resource fault or worker error invalidates the check. A successful receipt binds the source hash, worker, pins and axiom report. Generated tactics never run in a host Lean process.

## Development calibration protocol

The [runner](../benchmarks/minif2f/calibration.ts) uses one fresh direct attempt on the first selected Valid item in each of Mathd algebra, induction and IMO. If those outcomes are uniform, it uses Mathd number theory, AMC and AIME in that order, stopping on the first opposing outcome. The fixed tactic screen uses overlapping items and never feeds results to the writer. The staged engineering rehearsal must use a different development item. None of these runs counts toward an evaluation score.

The writer runs through a signed-in ChatGPT CLI at medium effort with tools disabled. Each successful proof must pass a second fresh isolated check with the same receipt. There is no retry or paid API fallback. Stop on any fault, missing usage, invalid response, failed replay, configuration change or insufficient reserve. A rejection records a single unsuccessful attempt. It says nothing about impossibility.

The maximum is six calls, 150,000 reported input plus output tokens and 30 minutes from campaign creation. Admission requires at least 25,000 remaining tokens and 480 seconds for the next call. Generation gets at most 120 seconds, verification 180, and a successful replay 180. Usage arrives after generation, so a final call can overshoot the token ceiling. The ledger records an overrun and blocks further calls. A crash leaves the reservation charged.

For a deliberately budgeted development run only, `node benchmarks/minif2f/calibration.ts seal <model>` binds the clean revision, environment, prompts, model, worker and preflight to an exclusive local plan. The seal makes no inference calls. The separate `--live <digest>` command consumes that plan once. Never regenerate a plan to retry a result. `node benchmarks/minif2f/calibration.ts audit` checks the plan and event chain against the assignments, proof receipts, reported costs and stopping decision offline. Keep the plan, ledger, proofs and outcomes private. CI runs the structural checks and synthetic tests only.

## Decision after Phase 1

The [Phase 2 protocol](paired-comparison.md) implements the matched development comparison and defines the decision rule for considering further evaluation.

- With mixed outcomes, retain this benchmark for designing a matched comparison. Freeze the policies, budget, counting rule, treatment of faults and minimum useful effect before any evaluation.
- With six equal outcomes, retire this writer and sample combination for comparison and revise the design on development data. Preserve all observations.
- On a protocol fault, stop and investigate. Do not recode a fault as a mathematical rejection.
- Keep all 48 evaluation problems sealed. The public sources are reproducible, so the seal is a procedural barrier against accidental use. The CLI rejects their IDs, the verifier refuses their tasks and the writer checks the full schedule before any reservation. Access for a future evaluation would require a separate reviewed path.

A small, deliberately diverse sample can establish that the measurement works. It cannot establish a strategy advantage, validate a predictor, estimate a general solve rate or support claims about previously unsolved mathematics. Forecasts remain disabled without independent evidence.
