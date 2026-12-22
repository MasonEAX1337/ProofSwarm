# Official Left to Solve targets

ProofSwarm v0.3 runs Left to Solve’s checker from a pinned [open-math-agents revision](https://github.com/lefttosolve2/open-math-agents/tree/c4a65d308c4f46f57c4bc2e4a5a4558d55fdf115). A successful run means the checker accepted that exact file against the pinned statement. A maintainer still decides whether to accept an upstream contribution. ProofSwarm does not claim tasks, submit files, open pull requests or send agent telemetry to Left to Solve.

## Inspect a result

Start the dashboard with Node 24.6 or newer.

```sh
npm ci
npm run dev
```

Open [Problems](http://localhost:3000/#problems), choose **Mathlib · Left to Solve** and filter by **Reference proofs**. Each example includes the statement, source revision, proof, checker output and a link to its GitHub Actions run. Save the proof and verdict individually. These files work offline once the application is installed.

| Target | What the proof establishes | What remains out of scope |
|---|---|---|
| [OeisA119591.conjecture.R1.H1](../verifier/official/proofs/OeisA119591.conjecture.R1.H1.lean) | For each natural number from 2 to 19, a positive exponent makes 2nᵏ − 1 prime under Mathlib’s `Nat.Prime`. | The unbounded case n > 19. Credit for the [reduction](https://github.com/lefttosolve2/open-math-agents/blob/c4a65d308c4f46f57c4bc2e4a5a4558d55fdf115/reductions/OeisA119591.conjecture.R1.lean) goes to @dogaozden. |
| [OeisA158110.a_0](../verifier/official/proofs/OeisA158110.a_0.lean) | The constant term of the exponential of a specified power series is one. The proof uses `coeff_subst'` and the inner series’ zero constant term. | Integrality of every coefficient. This target is a catalogue warmup. |

These are checks of existing mathematics. No novelty or model performance claim follows from them.

![Mathlib target showing the pinned prime theorem and matching CI verdict](mathlib.png)

## Browse the pinned catalogue

```sh
npm run mathlib:lint
```

This lightweight command needs GitHub access on first use, curl and Python 3. It downloads the eight [checksummed files](../verifier/official/SHA256SUMS) and runs the upstream linter on the two reference proofs. On a fresh install, set `PROOFSWARM_CHECKER_GIT=1` to use a filtered Git checkout in place of the individual curl downloads. Linux CI tries the filtered checkout first. If GitHub rate limits that checkout with HTTP 429, CI uses the individual downloads once. Other errors stop the job. Both routes check exactly the same digests. Refresh connections in Settings or restart the server to reload the index. Lint alone cannot verify a proof.

The pinned catalogue includes 3,925 entries. The importer exposes **3,696 direct targets and one reduction step**. It skips value placeholders that require a separate answer definition and names outside the supported syntax. The index applies the same Erdős status correction as the upstream linter. It contains 1,719 open, 1,809 known and 168 warmup entries plus the reduction. These counts describe the snapshot. The released suite verifies two reference targets. The [research branch checks](research.md#reproducing-the-engineering-checks) also exercise helper transfer to a separate declaration.

**Left to Solve** browses the live website. **Find pinned targets** searches the local snapshot. The live record may have changed since the pin. Only the local index supplies runnable identifiers, imports and theorem names. A downloaded template ends in `skip` and leaves the goal open.

## Run the checker

Use Git, curl, Python 3 and Node 24.6+. Allow room for a multi-gigabyte Lean distribution, Mathlib cache and compiled libraries. Start with one worker.

- On macOS, use Docker Desktop with Linux containers, BuildKit and support for `volume-subpath` mounts. The [setup image](../verifier/linux/Dockerfile) supports ARM64 and AMD64. A native Lean installation is only needed for the separate local tactic suite.
- On Linux or WSL2, use [elan](https://github.com/leanprover/elan) and a local Docker daemon matching the host architecture and file paths for bind mounts.

```sh
npm ci
npm run mathlib:setup
npm run mathlib:build
npm run mathlib:check
```

1. Setup checks out the [pinned Formal Conjectures sources](../verifier/official/targets.json) in `.data/mathlib/fc` for the dashboard. On macOS a separate, networked setup container installs the checksummed Linux Lean 4.33.1 release, fetches the pinned sources and Mathlib cache, and builds the shared library. It reuses a named Docker volume keyed by architecture and version pins. On Linux, elan and Lake do this work on the host. The repository root still uses Lean 4.19.0.
2. Build creates a small Docker image containing the checker’s operating system dependencies. Each check mounts the Linux toolchain, compiled project and upstream files read-only. On macOS these are three subdirectories of the volume. The worker verifies its copies against the pinned checksums and Git revisions. If the volume is removed, rerun setup and refresh connections.
3. Check runs both reference files through the scheduler. A negative control replaces the warmup proof with `skip` and requires a real unsolved-goal diagnostic. The final trial reconstructs the prime witnesses without passing the reference file to the worker. Successful checks save JSON under `.data/mathlib/results/`. GitHub Actions publishes the same directory as the `mathlib-verdicts` artifact.

If the Mathlib binary cache is unreachable, fix access to the upstream cache before retrying setup. The dashboard keeps the two references available. Setup and checks are independent of Codex authentication. The [CI workflow](../.github/workflows/mathlib.yml) can reproduce the trial on GitHub’s Linux runners.

## Search and replay

Refresh Settings after setup. **New run** lists the two references as well as the original local suite. For other targets, start from the pinned catalogue.

- **Replay reference proof** checks the reviewed file once. It uses a single worker and one attempt.
- **Witness search** is available for the finite prime step. Select one agent and four attempts. The worker proposes explicit exponents and Lean checks primality with `norm_num`. Bounds one and two leave gaps. Bound three adds no new witnesses, so the worker skips the duplicate. Bound four supplies all 18 witnesses, including n = 14 and k = 4. The final file must match the reviewed proof byte for byte in CI.
- **Codex proof generation** is opt-in and uses the signed-in ChatGPT CLI. The packet includes the target, pinned module, available source context and earlier diagnostics. The worker supplies tactics only. Every run uses a fixed theorem wrapper. Each model invocation counts against the attempt limit. Subscription access is required for this mode. No API-key fallback is configured.

Independent workers keep private histories. Adaptive workers share failed attempts and reserve distinct witness scripts within a batch. The two reference statements have no helper stage, so they do not measure lemma reuse. Compare equal budgets and engines in separate runs. Exclude reference replays from any claim about search performance.

## Verification boundary

The [worker](../server/mathlib.ts) runs as a non-root user with networking disabled, no extra capabilities, a read-only root filesystem, private scratch space, up to 4 GiB of memory, two CPUs and 160 processes per container. Each attempt gets up to five minutes or the remaining run budget. Docker must enforce these limits. No model-generated Lean is executed on the host.

The upstream linter checks the file layout and bans placeholders and unsafe constructs. The checker imports the official declaration or merged reduction, checks the actual theorem type, and audits dependencies after kernel verification. ProofSwarm also verifies process exit, problem ID, path, imports, theorem, target, guard output and the axiom report. Allowed axioms are `propext`, `Classical.choice` and `Quot.sound`. A rejected proposal spends an attempt. A checker fault pauses the run.

The dashboard compares the proof’s SHA-256 and all four version pins with the [recorded CI output](../benchmarks/mathlib.json). This detects stale files. The record is ordinary versioned JSON. Review the linked workflow or rerun the checker for independent confirmation.

The mathematical statements come from [Google DeepMind’s Formal Conjectures](https://github.com/google-deepmind/formal-conjectures/tree/9097e2f90e66d2f6244209cb1c07f7120d17ec53) under Apache-2.0. Setup downloads them separately. Follow [Left to Solve’s contribution guide](https://github.com/lefttosolve2/open-math-agents/blob/main/CONTRIBUTING.md) before preparing any external submission.
