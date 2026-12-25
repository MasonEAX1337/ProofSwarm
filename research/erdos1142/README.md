# Reproduce the bounded Erdős 1142 proof

[Interactive demonstration](https://proofswarm-erdos-1142.mab8249.chatgpt.site/) · [Working paper](ProofSwarm.pdf) · [Annotated Lean](Erdos1142.lean) · [All 18 assignments](panel.csv) · [Replay checks](https://github.com/MasonEAX1337/ProofSwarm/actions/workflows/bounded-1142.yml?query=branch%3Acodex%2Fautonomous-research)

Four persistent writers produced a proof that required components from two distinct sessions. On this statement the solo writer and the four independent writers reached their next-round reservation limits without finishing. ProofSwarm completed seven rounds, using 28 calls and 794,085 reported tokens in 49 minutes. **This is one matched observation.** The swarm used 37% more tokens than solo across the full panel and solved one extra theorem.

## The exact statement

For integers 2 < n ≤ 2⁴⁴, every difference n − 2ᵏ with positive integer k and 2ᵏ < n is prime exactly when n belongs to **{4, 7, 15, 21, 45, 75, 105}**. The [pinned statement and bibliography](https://github.com/google-deepmind/formal-conjectures/blob/9097e2f90e66d2f6244209cb1c07f7120d17ec53/FormalConjectures/ErdosProblems/1142.lean) credit Mientka and Weitzenkamp (1969). The unrestricted infinitude question is a separate declaration. This work claims no mathematical novelty.

## 1. Check the numbers locally

Use Node 24.6 or later. Run from the repository root. This first check needs no packages, Docker, secrets or previous research runs.

```sh
git clone --branch codex/autonomous-research https://github.com/MasonEAX1337/ProofSwarm.git
cd ProofSwarm
node --test research/erdos1142/evidence.test.mjs
node research/erdos1142/evidence.mjs
```

Expect 232,707 odd multipliers eliminated and seven survivors. The [independent arithmetic check](evidence.mjs) recomputes residue coverage, band endpoints and a proper divisor for every remaining case without using the Lean bit masks. The tests cross-check all 18 table entries and aggregate charges. An arithmetic check alone cannot certify a Lean term.

## 2. Verify the exact proof

Follow the [checker prerequisites](../../docs/mathlib.md#run-the-checker). Use a local Docker daemon, Git, curl and Python 3. Linux also needs elan. On macOS use Docker Desktop with Linux containers. Allow several GB for the pinned toolchain and Mathlib. Initial setup downloads dependencies. Stop other campaigns before replay. Use one verifier at a time.

```sh
npm ci
npm run mathlib:setup
npm run mathlib:build
node research/erdos1142/replay.ts
```

The [replay driver](replay.ts) uses the existing runner lock and isolated workers. The public edition adds comments, names the helper lemmas and spells out the goal. The [adapter](certificate.mjs) reverses only those editorial changes before checking the archival SHA-256.

```text
33923297774aacdba1a8a8d4312d7ce1217e99f86131765cc45196b499b8f447
```

Expect seven PASS lines. The first proves that the displayed goal is definitionally equal to the pinned theorem type. Two workers check the restored proof under the official statement and axiom policy. A term inspection requires both helpers. The final three controls must reject a blank proof and each individual helper deletion with the expected diagnostic. A timeout or memory failure cannot satisfy a negative control. None of these commands starts a live model or runs a generated submission on the host.

The structure writer supplied the reduction (w21) and four smaller bands (w25). The formalization writer supplied the two large bands (w28). These labels index calls within the original swarm assignment. Term inspection tests mathematical dependency. Attribution to sessions comes from the private journal. Deletion demonstrates dependency of this particular proof, without ruling out a different proof from another writer.

## 3. Understand the freeze

- The evaluated revision is [e974b934cca1581b898e0d109d2bd494609d9391](https://github.com/MasonEAX1337/ProofSwarm/tree/e974b934cca1581b898e0d109d2bd494609d9391). The [protocol](../../docs/swarm-panel.md), [prompts](../../server/campaign/swarm.ts), [execution order](../../benchmarks/campaign/swarm.ts) and [Lean 4.33.1 checker pins](../../verifier/official/targets.json) describe the search. The evidence package lives in a subsequent documentation and reproducibility change.
- The CSV has one row per problem and method in execution order. Tokens include cached input. Reasoning is already in output. Times are milliseconds. The elapsed clock includes verification. A reserve stop leaves the proof hash empty. A hash identifies archived bytes and does not by itself prove a result.
- The comparison covered six hand-selected known statements. All methods received the same ceilings per statement. The totals include failed work. Thirteen original proofs passed verification. The public package provides one proof and the aggregate records. The private journals, raw model submissions and other proofs remain outside Git. A third party can reproduce the arithmetic, table calculations and this Lean proof. A fresh stochastic run would be a different experiment.
- To preview the static demonstration, run `python3 -m http.server 8000 --bind 127.0.0.1 --directory research/erdos1142` and open [localhost](http://127.0.0.1:8000/). The seven rounds summarize observed submissions. The UI does no live inference or Lean execution. The [paper source](paper.html) prints on US Letter with browser headers and footers off, background graphics on and scale 100%. PDF metadata can differ between renderers.
