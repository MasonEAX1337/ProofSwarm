# Milestone 1 · Sustained autonomous proof search

**Decision.** Can a sustained research session solve a difficult, previously unresolved development problem? Require a proof of the exact original in two fresh isolated Lean workers, then replay the archived file in a separate process and show that removing the proof breaks it. A timeout, budget stop, partial lemma, format error, or successful rehearsal leaves the milestone open. This is a capability demonstration. It cannot measure an advantage over another policy, establish a new mathematical result, or establish cooperation.

## Selecting a hard case

The selector rebuilds the Phase 5 [PutnamBench](https://github.com/trishullab/PutnamBench/tree/5fb50bbcdc24954889e571005dee91c199384360/lean4) development panel and re-audits the 96 recorded outcomes. Among B6 statements require one and only one with four actual Lean rejections across the first attempt, continuation, fresh medium repair and fresh extra-high repair. Unusable responses do not count as mathematical failures. Require the original binders, namespace openings, quantified statement and pinned archive digest. The incomplete proof and a one-line automation control must fail before dispatch. The preparation step sends no earlier proofs, reference solutions or problem-specific hints to the writer.

This rule was designed after inspecting historical outcome labels. The selected task has been exposed. Exam position and previous failures are difficulty indicators for this system. Do not report a held-out success rate or an isolated effect of increased effort. Do not change the selection rule if this run fails.

## Search policy

Use one ChatGPT-authenticated, tool-free extra-high Codex thread at a time and one serial verifier. Give the writer the complete theorem and substantial space for local intermediate mathematics. After rejection, return located diagnostics, up to eight checked Mathlib signatures from requested or unresolved names, and available evidence about the verified prefix. The diagnostic probe fails intentionally. Only a complete source can earn credit. The writer may change its mathematical approach. A fresh thread receives the latest checked script and, if different, the one with fewest errors.

Count a new high in kernel-checked local facts, reduced goals, a newly isolated missing lemma, a longer prefix with verified facts, or fewer compiler errors as progress for scheduling only. Reset the conversation after three stagnant turns, four turns in one thread or an input over 60,000 tokens. Stop after six consecutive turns without progress, two consecutive invalid or duplicate responses, or at a 100,000-token checkpoint with no progress or four stagnant turns. These are resource heuristics, never estimates of solvability.

| Profile | Total reported tokens | Calls | Elapsed time |
| --- | ---: | ---: | ---: |
| small | 500,000 | 12 | 3 hours |
| standard | 1,000,000 | 24 | 6 hours |
| extended | 3,000,000 | 60 | 12 hours |

A profile is a ceiling and grants no authority. Require a separate allowance for live work. The controller reserves 65,000 reported tokens and 1,720 seconds before each turn, including time for verification, replay and diagnostics. Each writer request has up to 900 seconds. Post-call token metering may overshoot. Usage includes cached input and already includes reasoning within output. Stop on unknown usage, overrun, environment drift, provider fault or failed replay. Never refund a crash, substitute another family, or fall back to a paid provider.

## Local operation

Use the original checkout with pinned Mathlib, Docker and the private Phase 5 ledger intact. A fresh clone can run synthetic tests. The development campaign cannot be reconstructed from public files alone.

```sh
node --test tests/capability.test.ts
npm run capability -- status
npm run capability -- rehearse standard
# Only once with separate authorization for this profile and the printed manifest
npm run capability -- start standard "$MANIFEST" --live --accept-reported-metering
npm run capability -- audit
# Only for an accepted proof, from a separate process without writer credentials
npm run capability -- replay
```

Rehearsal seals the controls, source policy, revision, target, environment and budget. The live clock begins at the ledger binding. Status, audit and replay cannot start a writer. Status reports calls, total tokens, output, reasoning, cached input, checks and progress. Treat unknown metering as unresolved. Inspect the ignored `.data/campaigns/capability-01` directory for the original report, journal and verified source when present. Keep these files and the separate receipt private. An archive hash detects changes relative to retained copies. A later replay cannot upgrade the campaign verdict.
## Retrospective recovery from archived rejections

A separate offline route tests whether the audited earlier work already contains enough mathematics to close the theorem. It has no writer, accepts no supplied solution and leaves the old study unchanged. It can verify a repaired original. Record this outcome separately from a new prospective campaign, even when both use the same theorem. Designing a rule after observing a diagnostic is exploratory.

```sh
# Run once on the original private development ledger
npm run recover -- run
# In a fresh process without writer credentials
npm run recover -- replay
```

The [recovery engine](../server/campaign/recover.ts) matches every archived source to the statement and its old receipt. It rechecks a rejected source and only considers a simplifier when Lean identifies its exact failure location. The first change makes a non-progressing step optional. If that leaves only equality goals in a local proof, the second change tests reflexivity at the end of that block. Both changes must pass the unchanged full checker. A failed trial receives no credit. Preserve unsuccessful versions before refining the rules.

Replay rebuilds the proposal from the rejected parent, tests the intermediate failure when applicable, checks the final bytes and rejects the incomplete control. The [local campaign page](http://127.0.0.1:3000/#campaign) requires the saved receipt, source and independent replay before displaying the proof. **Download Lean proof** returns exactly the checked file. Historical charges belong to the original attempts. Report new calls and verifier time separately. No evidence from this path demonstrates a scaling benefit, a causal handoff or an original mathematical discovery.
