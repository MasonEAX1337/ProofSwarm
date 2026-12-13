# Phase 4 · Should the same writer repair a proof?

[Phase 3](contest-confirmation.md) compares giving a new writer a Lean rejection with asking a new writer to start over. A second writer could help simply because it gets useful information. Phase 4 gives the original writer the same feedback, measures whether switching writers helps, and repeats the entire process at a higher reasoning setting.

The design takes two lessons from work on [test-time scaling](https://aclanthology.org/2026.acl-srw.1/) and [matched thinking budgets](https://arxiv.org/abs/2604.02460). Include a serious single-writer comparison. Record how much compute each strategy actually uses. A second call, a larger token limit and a different reasoning setting can all have different effects.

## The six policies

For each statement, start two separate conversations using the same model and theorem packet. Run one at medium effort and the other at extra-high effort. Each effort gets its own first response. The three policies at a given effort all start from that same response.

| After a checked Lean rejection | Next writer | Information supplied |
|---|---|---|
| Continue, `stay` | Original conversation | First script, public technique note and Lean diagnostic |
| Handoff, `relay` | Fresh conversation | Identical packet to the continuing writer |
| Blind retry, `blind` | Fresh conversation | Original theorem packet alone |

The [thread adapter](../benchmarks/minif2f/threads.ts) keeps the original ephemeral [Codex conversation](https://developers.openai.com/codex/app-server/) alive through verification. The second turn of that conversation can retain additional context. Both fresh writers start with empty history in separate processes. A tool invocation, a model change, missing usage or an unexpected conversation identity invalidates the run. The adapter keeps hashes of conversation and turn IDs and reconciles the new usage against cumulative counters. No raw provider event stream is part of the study dataset.

This compares continuing one conversation with transferring explicit information to a second invocation of the same model. It does not identify an effect of distinct model weights, unrestricted teams, long discussions or cross-problem learning.

A verified first response ends the problem for all three strategies at that effort. An invalid first response or a measured resource miss also ends it, without credit. Only a usable compiler rejection triggers the three continuations. Each gets exactly one attempt. The first two calls at different effort levels can overlap. Continuations for one effort can overlap, with no exchange between them. The ledger reserves each wave before dispatch. A hash chooses the order of effort levels and continuations. Verification is serial. Each credited script needs matching receipts from two fresh, pinned, isolated Lean workers.

## Paired benchmark

The [selector](../benchmarks/minif2f/scaling-panel.ts) interleaves 16 miniF2F Valid statements and 16 [PutnamBench](https://github.com/trishullab/PutnamBench/tree/5fb50bbcdc24954889e571005dee91c199384360/lean4) statements. It filters duplicate families, matching normalized templates and near-identical symbolic expressions.

- Take the final 16 non-AMC statements in the fixed contest ordering. At sealing, reconstruct the prior exposure history and reject any overlap with attempted families. The original panel and all Test items stay excluded.
- The [Putnam lock](../benchmarks/minif2f/putnam.lock.json) pins the Apache-licensed Lean source files and license by SHA-256. The source screen uses A1–A3 and B1–B3 files with `import Mathlib` alone before the problem comment and no separate answer definition. Admit only a single simple theorem header with a bare placeholder. Preserve the mathematical statement, normalize whitespace, discard informal text, and replace the public declaration name with `candidate`. Take 16 by increasing header length with seeded tie breaks. This selects a tractable subset of the [published benchmark](https://arxiv.org/abs/2407.11214). It cannot measure performance on the full competition.
- Sealing verifies all 32 statements and positive and negative controls. No label, reference proof, original identifier or solution enters a prompt. Here the internal `Valid` flag on Putnam tasks denotes local development eligibility. It implies no upstream partition. The existing checker uses the same contest receipt format for both sources.

## Budget and measurement

| Limit | Medium | Extra high |
|---|---:|---:|
| Requested reasoning setting | `medium` | `xhigh` |
| Reported tokens per proposal | 30,000 | 65,000 |
| Generation deadline | 420 s | 900 s |
| Per Lean invocation | 120 s | 120 s |
| Maximum calls per policy per statement | 2 | 2 |

The campaign has ceilings of 256 calls, 4.8 million reported tokens and five hours. Admission needs room for eight calls, 380,000 tokens and 4,800 seconds. These are reserves. The runner records measured usage and immediately stops on a metering error or overrun. Usage arrives after generation, so the final wave can exceed the token threshold. Unknown usage remains unknown. A crash leaves its reservation charged. A first check that hits the deadline or a [confirmed memory limit](contest-confirmation.md#handling-a-confirmed-container-memory-limit) has no verified proof. A failed replay or unexpected worker fault is terminal.

Physical totals include a common first proposal once. A virtual policy is charged the full first proposal and its own continuation if triggered. Total tokens include cached input. Reasoning is part of output. Never add either to total tokens a second time. Active time sums generation and checker durations. Wall time includes concurrent generation, setup and other work inside the campaign. No token counter measures hardware cycles directly.

Report both the observed ratio of reasoning tokens and the solve counts. Require at least 25% more aggregate reasoning tokens at extra-high effort before interpreting that setting as a substantial increase in reasoning work. Also check the first calls and per-call usage. A higher setting can reduce the need for repairs and change the mix of failed problems.

## Decisions

Use one fixed final analysis of 32 families. At family 12, stop for low yield if all family contrasts are zero or if fewer than three rejections across both settings coincided with equal first-pass counts. No partial study receives a significance test. Do not extend the sample in response to the scores.

The [analysis code](../benchmarks/minif2f/effects.ts) gives each family equal weight, including ties. For each family compute five paired differences from zero-or-one verified outcomes.

1. Handoff minus continuing, averaged over the two effort settings.
2. Handoff minus blind retry, averaged over the two settings.
3. Extra high minus medium, averaged over the three policies.
4. The change from medium to extra high in the handoff advantage over continuing.
5. The change from medium to extra high in the handoff advantage over blind retry.

For each contrast, retain its family magnitudes and enumerate the signed sums by dynamic programming. Count both tails at least as extreme as the observed absolute sum. This is exact under independent, conditionally symmetric signs given those magnitudes. It is a stronger assumption than a mean difference of zero. Holm adjustment controls the five tests together at 5% under valid individual null tests. A directional recommendation also requires at least five percentage points of absolute gain, the same direction in both source cohorts, and no reversal on excluding families with invalid or resource-limited responses. Results for the subset of rejected first calls are descriptive. An absence of evidence leaves open smaller differences.

## Running the checks

From the repository root, install dependencies and prepare the [isolated checker](mathlib.md#run-the-checker). The following commands need no model calls. Only preflight needs Docker.

```sh
npm run panel -- fetch
node benchmarks/minif2f/scaling-panel.ts fetch
node --test tests/minif2f*.test.ts
node benchmarks/minif2f/phase4.ts rehearse
node benchmarks/minif2f/scaling-panel.ts preflight
```

The rehearsal uses synthetic rejections and exercises the low-yield stop. The [runner](../benchmarks/minif2f/phase4.ts) separates `seal` and `--live <digest>` for an independently authorized study on the machine with the original exposure ledger. It requires signed-in ChatGPT and rejects external tools, fallback providers and duplicate launches. Only the live command issues proposals. Reconstruct an uninterrupted local result with `node benchmarks/minif2f/phase4.ts audit`. Keep all live data and proof material under ignored `.data/phase4`. The study never promotes a scheduler automatically.

## A stopped study

Lean can wrap a deterministic recursion error in a tactic error. The [checker](../benchmarks/minif2f/verify.ts) recognizes a structured nested limit only on exit 1, inside the proof, with a subsequent Lean axiom report. This path can only reject. An unrecognized failure stops the run. The original writers are ephemeral and cannot be reconstructed from their recorded answers.

For a narrowly defined interruption after the checkpoint, `node benchmarks/minif2f/phase4.ts --unused inspect` verifies the opening journal and two offline reproductions of the affected source. It requires a rejected first script followed by a checker fault on the other opening script, with two identical, located nested recursion diagnostics from the isolated checker. The private `classify.json` and `recheck.json` inputs contain the same source digest and the matching worker exit code and output. The interrupted family earns no credit. Neither of its first calls can be repeated.

After a manual amendment and separate seal, a descriptive block can cover only the untouched remainder in its original order. Its journal starts with the original chain and inherits the original clock and spending. The `--unused audit` command on the same entry point verifies that block offline. Report the two blocks separately, include all interrupted charges, and withhold formal tests even if the remaining assignments finish. No replacement family or second extension is allowed.
