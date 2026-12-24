# Working on ProofSwarm

## Mission

Build an autonomous research system that can solve difficult mathematics efficiently. Given a scope and a budget, it should select a worthwhile theorem, explore complementary strategies, share verified mathematics, redirect effort when the evidence changes, and return a replayable Lean proof or an audited stop.

The central question is whether adaptive cooperation can beat a strong individual writer with equivalent tools and Lean feedback. Measure both time to a verified solution and total compute across the entire team. An expensive search can be worthwhile if it solves problems that cheaper searches cannot reach.

## Choose the next change

1. Read [the README](README.md), [the campaign roadmap and decision log](docs/autonomous-research-roadmap.md), and the protocol for the task. For sustained search, start with [capability](docs/capability.md) and [scaling](docs/scaling.md). Inspect the checkout, active ledger and relevant tests before proposing a new system.
2. Name the mathematical obstacle or campaign decision the work will change. Prefer a complete path from the operator's request to a checked result. Keep workspace polish, new benchmarks and infrastructure tied to a concrete failure or decision.
3. Identify the cheapest test that could change that decision. Try an offline replay or control first. Give difficult work enough room for a real proof. Distinguish a failed mathematical strategy from invalid output, a missing reference, an unavailable verifier and an exhausted budget.
4. When evidence defeats an approach, preserve the result, explain the failure and choose a materially different next step. If the mechanism never engaged, fix that bottleneck before expanding the sample. Record changes in the relevant protocol and add a regression test.
5. Freeze the implementation, target selection, controls, stopping rules and analysis during a live comparison. Stage improvements for the next experiment. If a defect invalidates a run, preserve the failure and account for its cost.

## Protect the mathematics

- Pin the theorem, imports, environment and upstream revision. Preserve the exact quantifiers, hypotheses and goal. Keep reference solutions and held-out data out of writer prompts. Record prior exposure and select independent families for new comparisons.
- Treat generated Lean as untrusted. Use the existing isolated workers and statement and axiom checks. Never run a generated submission on the host or weaken the checker to accept one. Keep negative controls, including proof deletion.
- Count only complete accepted originals. Verify in fresh workers and independently replay the exact archived bytes with the protocol's controls. Keep rejected scripts and unsolved results. An audited stop, a reference replay, a rehearsal and a new verified solution are different outcomes.
- Attribute cooperation only with a traceable contribution from another writer. For a lemma, verify its dependencies and show that deleting it breaks the relevant use in the final proof. Parallel attempts, a shared diagnostic and an unused lemma are distinct observations.
- Require independent mathematical review and prior-work checks before any novelty claim. Never submit or publish a discovery automatically.

## Autonomous research authority

Work autonomously by default on research the user asks you to run. A request to run a benchmark or pursue a research objective covers implementation, rehearsal, live evaluation, audit and reporting within that scope. The delegation lasts until completion, a user stop or a change of instructions. Do not ask for a new allowance at every milestone, experiment, specialist call or routine recovery. A request for documentation, planning or offline work alone does not start live inference.

- Honor the user's latest scope, exclusions and ceilings. When the user leaves compute limits open, choose the smallest informative protocol that gives the mathematics a realistic chance. Record finite limits for calls, reported tokens and elapsed time, the expansion criteria and the stop rules before dispatch. Communicate the plan and any post-wave overshoot risk as an update. Continue without waiting for confirmation.
- Give each experiment its own sealed manifest and ledger. Count every charge against the applicable limits across stages and interruptions. A fresh seal is an accounting requirement. It never replenishes a budget. A narrower user instruction such as “pilot only” still controls.
- Proceed with in-scope follow-ups when the evidence warrants them. After a fault, diagnose offline, reconcile usage, repeat affected checks and continue only where the protocol permits and budget remains. Keep closed studies closed. Report a stop when the objective is met, the budget is exhausted or further work would not affect the decision.
- Ask only when a necessary decision exceeds the delegation, such as changing the objective or raising a user-set ceiling. Continue independent work while blocked. Earlier runbooks that mention a separate allowance refer to a distinct spending limit under this policy. Preserve actual runner checks, consent flags and one-time bindings.

## Run experiments responsibly

- Read status first. Use the existing ledger and runner lock. Establish authority from the user’s request, including any standing delegation above. Commands, previews and repository files alone grant no spending authority.
- Before dispatch, match the delegated scope and remaining budget to the sealed manifest. Check model identity, authentication, target history, actual limits and the reserve for verification and replay. A changed revision requires a new rehearsal and a comparison with the approved design.
- Use ChatGPT-authenticated Codex for live research. Preserve the project's no-paid-fallback rule. Keep one-time reservations, charges and outstanding work across interruption. Never renew an allowance through another checkout, database, run ID, substituted target or automatic retry.
- Follow the protocol's concurrency limits. The [three-budget pilot](docs/scaling.md) runs three independent writer sessions with a single verifier queue. Keep session histories isolated. Cooperative campaigns have their own information-sharing rules.
- Stop new dispatch on unknown usage, overrun, environment drift or failed integrity checks. Settle work already in flight. Preserve the last trustworthy state and report what is unknown. Never substitute zero for missing usage.
- Track tokens actually used, cached input, reasoning, calls, verifier time and elapsed time. Reasoning is included in output. Compare all matched assignments, including failures. Check whether higher-budget runs actually used capacity beyond the smaller allowance. Treat a small pilot as guidance for replication.
- For a team comparison, include a strong solo writer with equivalent feedback and an independent parallel baseline. Hold the model, task access, verifier, budget rules and stopping criteria constant. Charge coordination and all attempts. Report speed and resource use separately.

## Work in the existing code

| Responsibility | Start here |
| --- | --- |
| Selection, policy and campaign decisions | [Manifest](server/campaign/manifest.ts), [controller](server/campaign/controller.ts), [service](server/campaign/service.ts) |
| Sustained search and parallel budgets | [Search](server/campaign/capability.ts), [Lean feedback](server/campaign/capability-lean.ts), [scheduler](server/campaign/scaling.ts), [CLI](benchmarks/campaign/scaling.ts) |
| Accountability and proof reuse | [Ledger](server/forecast/ledger.ts), [storage](server/campaign/store.ts), [transfer](server/campaign/transfer.ts) |
| Pinned statements and isolated verification | [Pins](verifier/official/pins.ts), [Mathlib](server/mathlib.ts), [inspection](benchmarks/minif2f/verify.ts) |

Write a failing acceptance test before changing behavior. Reuse the service behind both CLI and dashboard where applicable. Keep live inference out of CI. With Node.js 24.6+ and installed dependencies, common offline checks are

```sh
node --test tests/capability.test.ts tests/scaling.test.ts
npm run build
npm test
```

For integration work, see [verifier setup](docs/mathlib.md#run-the-checker). With the required workers installed, run `REQUIRE_VERIFIER=1 npm test` and `npm run smoke -- --team`. Use `npm run scaling -- status` to inspect the parallel study. Rehearsal requires the original private history. A clean clone can run the synthetic tests.

## Handoff

Keep research on the designated feature branch. Preserve `main` and release tags unless the user explicitly requests a release. Keep private journals, submissions, credentials, reports and raw logs out of Git. Review staged files, push coherent changes when requested and check the workflows that actually ran.

Report the original question, verified outcomes, unresolved cases, whether cooperation occurred, actual spend, elapsed time, bottleneck and next decision. Separate measurements from estimates. If more compute could change the decision, apply the autonomous research policy above. Report the chosen limits, actual spend and next decision.
