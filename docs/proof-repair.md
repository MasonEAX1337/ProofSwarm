# ProofSwarm v0.2

## Run a repair

Use Node 24.6+ and a local Docker daemon with BuildKit. On macOS, start Docker Desktop with Linux containers. On Linux or WSL2, use a Linux Lean 4.19.0 distribution matching the Docker host architecture. The example assumes elan is on PATH for trusted host tactics.

```sh
elan toolchain install leanprover/lean4:v4.19.0
npm ci
npm run verifier:build
npm run smoke
npm run smoke -- --team
npm run dev
```

On macOS, a Docker build stage selects the Linux ARM64 or AMD64 release and checks its SHA-256 before unpacking it. On Linux, the build takes the local Lean distribution from elan or `LEAN_BIN=/absolute/path/to/bin/lean`. Both paths copy the Lean executable, shared libraries and compiled modules into a minimal Debian image. The two smoke commands run locally without Codex. They return a nonzero exit status unless the goal verifies. CLI traces are saved to `.data/`. Dashboard trials are stored in SQLite separately.

| Engine | Proposal | Checker |
| --- | --- | --- |
| Local tactics | Fixed tactic portfolio | Host Lean |
| Local proof repair | Deterministic script synthesis using diagnostics and Lean rewrite suggestions | Docker |
| Codex tactic selection | Bounded list of tactic IDs | Host Lean |
| Codex proof generation | Multiline tactic body and short note | Docker |

The local generator uses heuristics for arithmetic, induction, lists and finite decision procedures. It can use helper lemmas and rewrite suggestions. The A119591.H1 replay uses its own trial-division certificate generator. All trials start from reviewed targets. None of these modes execute Lean declarations downloaded from the catalogue.

## Test Codex access

Use a current Codex CLI on the machine running ProofSwarm. Check your plan's usage settings before opting in. Each command below that includes `--codex` consumes plan allowance when successfully authenticated.

```sh
codex login
codex login status
npm run smoke -- --codex
```

The smoke test permits up to two CLI calls for one worker. After confirming the model returns a proof, use `npm run smoke -- --codex --team` for up to six calls in batches of three. Set `PROOFSWARM_MODEL` to pin an available model. A saved login only identifies the authentication method. A rejected session, quota failure or missing verifier pauses the dashboard run. Reauthenticate on the same machine, choose **Settings → Refresh connections**, then **Resume** if attempts remain. There is no automatic API-key fallback. Never paste credentials into ProofSwarm.

## How a revision works

1. The runner reserves a batch and freezes the history. An independent worker sees its own branch. An adaptive worker can also see peer failures and checked helpers.
2. The [writer](../skills/proof-generation.md) receives the fixed theorem, definitions, any available helper, the previous proof and diagnostic, and up to five other relevant proposals. It returns JSON with a proof body and a public note. Only the body enters the Lean file.
3. The runner rejects empty, oversized and structurally invalid proposals, fixes indentation and appends a named axiom audit. A malformed proof spends one reserved attempt. An infrastructure failure pauses scheduling.
4. Each generated file is supplied on stdin to Lean. A successful run needs a zero exit code, no error diagnostics, and one audit message for the expected name at the final line. The allowed axioms are propext, Classical.choice and Quot.sound. A checked helper alone never solves the target.
5. The next batch uses the compiler diagnostic to propose another proof. The local adaptive generator reserves distinct proposals within the batch. A model can still repeat an earlier tactic. The trace records the revision parent, verifier duration, source, diagnostics and any reported token counts.

## Verification boundary

Docker runs with a non-root UID, no network, a read-only root filesystem, no host mounts, no added credentials, no Linux capabilities, a PID limit of 48, a 768 MiB memory limit and one CPU per worker. Use a Docker host that enforces cgroup limits. The runner limits compilation to 30 seconds or the remaining run deadline, whichever comes first. It attempts container removal on interruption and never falls back to host Lean for generated code.

The text filter is a preliminary guard. This is a local research tool, not an adversarial proof certification service. Treat downloaded proof files as code and review them before running outside Docker. The verifier uses Lean Std. It does not import Mathlib or replace Left to Solve's official pinned checker.

## Reproduce a comparison

`npm run benchmark -- --generate` runs the eight development targets with local repair. The original `npm run benchmark` uses the fixed portfolio. Adding `--codex` to either command opts into model inference with up to 144 CLI calls at default settings. Set `ATTEMPTS` to adjust the per-task, per-policy cap. These are attempt limits, not guaranteed token budgets. The recorded repair study and original benchmark are deterministic development runs. They cannot establish a model advantage.
