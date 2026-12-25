# ProofSwarm · Autonomous mathematical research

**Living specification · Revision 5 · 24 December 2026**

Baseline [v1.5.0](https://github.com/MasonEAX1337/ProofSwarm/tree/v1.5.0) · [First campaign](#c1--one-complete-autonomous-campaign) · [Acceptance tests](#acceptance-tests) · [Later campaigns](#after-the-first-campaign) · [Decision log](#decision-log)

**First deliverable.** An operator sets the research objective and either supplies resource limits or delegates their selection. The agent follows the [autonomous research policy](../AGENTS.md#autonomous-research-authority) through completion or an audited stop. ProofSwarm selects one problem, assigns complementary work, checks the mathematics, changes course when evidence warrants it and returns a replayable result. No one picks the winning attempt, supplies a missing lemma or pastes a repair mid-run. The operator retains pause and stop controls.

**Long-term objective.** Find worthwhile problems, coordinate competing and cooperating agents, accumulate checked mathematics and ultimately produce a contribution that survives independent mathematical review. Measure success by distinct complete statements verified under the declared compute and time limits. Keep a separate record of contributions confirmed by external review.

**Research question.** Given the same opportunities, solver, Lean feedback and resource limits, does coordination solve more problems than a strong single writer? Which mechanism explains the difference? A negative answer is a useful result and changes how the system should allocate work.

**Scope of the first implementation.** Deliver C1 with a real, audited outcome. Later stages are conditional decisions. They do not require a positive result and they never justify more spending by themselves. Changes to the manual editor, general UI polish and unrelated benchmarks are out of scope unless a failing campaign acceptance test requires them.

## What counts as progress

| Claim | Minimum evidence | What stays unresolved |
| --- | --- | --- |
| A campaign ran autonomously | One legitimate live selection through final adjudication with no manual mathematical intervention, complete accounting and successful audit | Whether it found a proof |
| A theorem was proved | Exact pinned original accepted twice in fresh isolated workers, including independent replay of the exported bytes | Novelty, generality and relative performance |
| Agents cooperated | Distinct model invocations and a recorded dependency from one agent's checked fact or rejected attempt to another's changed action | Whether the handoff caused a win |
| A lemma mattered to this proof | The complete proof passes and a valid deletion control breaks it for the expected dependency | Whether another proof could avoid the lemma |
| A strategy improves results | Frozen, independent, adequately sensitive comparison at equal caps that passes its declared gate | Transfer to other cohorts or budgets |
| A new mathematical contribution was made | Exact formal claim, status and prior-art checks, independent reproduction and human mathematical review | Any stronger statement or unsolved parent problem |

For every proposed feature, name the campaign decision it changes, the mathematical artifact it produces or the failure it prevents, and a test that could show it is unnecessary. Defer the feature if none applies.

The product is the campaign. The editor is for inspecting, exporting or manually forking work. A dashboard, test count, benchmark size, token count, helper count or successful demo cannot close a research milestone by itself.

## C1 · One complete autonomous campaign

**Decision after C1.** Can we trust the system to spend a small allowance on an actual mathematical target, respond to evidence and explain the result? Measure this before training a predictor, expanding the catalogue, adding a new agent framework or scheduling a large study.

### The operator's experience

1. Choose **Campaign → Preview campaign**. The first preset offers public, pinned, non-reference **Known** and **Warmup** development problems. Show every resource limit, the data sent to the writer, the verification reserve and the possibility of an unsolved result. No private notebook or prior study is selected.
2. **Preview** shows eligibility, exclusions, a provisional selection, alternatives, evidence gaps, likely plan and cost limits. This is free of model calls. **Start campaign** binds a sealed plan to one allowance. Provide equivalent CLI commands.
3. Watch the selected formal statement, why it was selected, visible agent assignments, checked dependency graph, elapsed and remaining resources, last observation, next decision and stop reason. Navigation and browser closure never control the worker.
4. Open the final report. It must answer “What was attempted?”, “What changed after feedback?”, “What did Lean verify?”, “What did it cost?” and “What new evidence would justify another attempt?”. Replay from a fresh process with no model access.

The service advances through `preview → sealed → selected → dispatch → check → decide`. A decision leads to another authorized wave, deterministic composition, final replay or a reasoned stop. Every terminal path goes through accounting and audit. The sealed preview fixes the pool and rule. Live selection recomputes the winner under that rule, records any exclusions and freezes the chosen input. Changes to the pool, policy, pins or authorization invalidate the preview. A pause is a checkpoint, never a new run.

The feature branch exposes [one campaign service](../server/campaign/service.ts) through the [CLI](../benchmarks/campaign/cli.ts) and [dashboard](../src/Campaign.tsx). Keep the server on localhost. Run commands at the repository root with the pinned Mathlib installation. Preview and rehearsal never dispatch a writer. Each campaign needs a bounded manifest within the user’s delegation. Choose and seal those limits autonomously when the user leaves them open. A preview cannot renew a spent allowance.

```sh
# No model calls. Copy MANIFEST from the preview output.
npm run campaign -- preview --preset first
npm run campaign -- rehearse --preset first

# Only for an in-scope campaign with its original unused binding.
npm run campaign -- start --manifest "$MANIFEST" --live --accept-reported-metering
ID=first
npm run campaign -- status "$ID"
npm run campaign -- audit "$ID"
npm run campaign -- replay "$ID" --fresh
npm run campaign -- export "$ID"
```

Preview must return a sealed manifest path (`MANIFEST`) and start must return a campaign identifier (`ID`). Allow `pause`, `resume`, `stop` and `export` by campaign ID. Resume uses the original authorization and unspent balance. Replay checks mathematical evidence and accounting without generating proposals. Preview, rehearse, audit, export, replay, test and CI must have no model dispatch capability.

Use `pause first`, `resume first` and `stop first` after `npm run campaign --`. Observe `status first` in a second terminal while the foreground CLI owns the run. A server-owned campaign continues after tab closure. A process crash requires explicit resume. An ambiguous reservation is never regenerated. Always preserve the original ignored `.data/forecast/dashboard.sqlite` and `.data/campaigns` tree. A new checkout without the exposure register cannot reproduce the same selection.

The local CLI audit validates the saved manifest, offered-pool digest, source, charges, ordered events and separate receipt. Replay uses the same image fingerprint and a fresh process. Review `.data/campaigns/first/review.json` locally before disclosing any data. Even the filtered export includes mathematical source and diagnostics. The receipt detects changes relative to retained copies. Anyone able to replace all copies is outside this trust model. No writer can authorize its own proof.

### C1.1 · Select a problem without seeing an answer

**Input.** A pinned catalogue revision, a statement-only development pool, family assignments, an exposure and exclusion register, a seed, environment fingerprints and a versioned policy. Store the selected statement and definition hashes before generating any proof.

- Use [the official snapshot](../server/official.ts), [catalogue assessment](../benchmarks/forecast/preflight.ts) and [family grouping](../server/forecast/targets.ts). Fail closed if the snapshot silently falls back to the two replay controls. Preserve families reserved for evaluation. Unknown split membership is ineligible until reconciled.
- Exclude reference replays, reductions, placeholders, unpinned sources, previously solved targets, reference variants, private studies' sealed families and any item with a known answer in the supplied context. Deduplicate by normalized statement and group near duplicates by module, shared source and reviewed links. Preserve the full offered denominator and all exclusion reasons.
- Restrict writer input to public declarations and the minimum reviewed definitions. Use a conservative extractor with a rejection path. Strip comments, solutions, source metadata and local paths. Never pass the raw module, repository, private journals or published proof files to the model. If the context cannot be built automatically, skip the target.
- Rank deterministically. Prefer a valid two-branch decomposition that fits the budget, then fewer unresolved context requirements, then seeded order by family and statement hash. No past answer quality, solved labels from evaluation or unvalidated probability may influence the ranking. Report eligibility separately from mathematical difficulty.
- On the first three ranked candidates at most, check the exact formal target and imports in isolation, confirm a deliberately incomplete submission fails for the intended reason and validate the proposed subgoal types. A missing import, timeout or worker fault is an infrastructure issue. A syntactic split that fails type checking removes the graph route only. Keep the first feasible direct route as fallback. Select one target, record alternatives and **lock it before the first live call**. No target replacement after observing a proposal.
- If no graph route works, allow two genuinely different direct approaches with feedback sharing. Record `graph_unavailable` and keep graph validation open. If no valid target remains, return `blocked_preflight`, spend zero model calls and fix the selection problem offline. Do not substitute an editor example or relax the verifier.

**Why test the split first?** A read-only scan at the baseline returned 3,697 catalogue entries. Only 12 Known and one Warmup non-reference entries passed the current static split feature. These are syntax matches before context review, exposure exclusions and Lean checks. They are neither eligible sample counts nor difficulty estimates. Reproduce against the pinned installation with the following command.

```sh
node --input-type=module <<'NODE'
import { catalogue } from './benchmarks/forecast/preflight.ts'
const c = catalogue(undefined, 6)
console.log(c.digest, c.rows.length)
for (const cohort of ['Known', 'Warmup']) {
  const matches = c.rows.filter(r => r.status === 'eligible' &&
    r.target?.cohort === cohort && r.target.features.splittable)
  console.log(cohort, matches.length)
}
NODE
```

### C1.2 · Dispatch work and make decisions

Start with the smallest useful coordinated policy. Preserve the existing serial research protocols for reproduction. The new controller issues **waves of up to three independent model invocations**, with at most one memory-heavy Lean worker at a time on the reference Mac. Spend fewer calls when dependencies, independent ideas or budget are limited. Check capacity before launch. Do not multiply a campaign's allowance by its worker count.

| Boundary | Allowed action | Evidence required to continue |
| --- | --- | --- |
| Selection | Prefer [the deterministic splitter](../server/decomposition.ts) for a closed conjunction or equivalence. Retain a direct proof route. | Subgoals are well typed, distinct, acyclic and relevant. Recombination targets the original proposition. |
| First wave | On a valid split, ask one writer for a whole proof and separate writers for each ready helper. Otherwise try two distinct direct strategies. | Each assignment has a distinct objective or tactic family, a bounded output schema and a reserved slot. |
| Checking | Settle all launched calls, validate bodies and check the whole proof first. For an unresolved goal verify returned helper candidates individually. | Accept only a machine verdict tied to the frozen target, environment, source hash and dependency closure. |
| Coordination | When all roots are proved, try deterministic composition before another paid step. With a partial graph, try one new missing prerequisite only if synthesis still fits. | A fully checked fact, a fresh Lean rejection, a genuinely different method or a changed constraint justifies each action. |
| Repair or switch | Give the rejected script and its actual Lean diagnostic to a writer. Use a verified helper where applicable. Retire an unproductive route and redirect remaining capacity to the direct route. | The log names the failed assumption, what changed, the proposed next action and the alternative forgone. |
| Finalization | As soon as any original theorem passes, forbid new dispatch, settle outstanding charges and independently recheck the exact exported solution. | Two matching successful receipts and an in-budget ledger, or an explicit non-credit disposition. |

**Illustrative trace, never a required outcome.** For `A ↔ B`, one agent tries the complete theorem, one proves `A → B` and one tries `B → A`. Lean rejects the direct proof. The forward proof checks. Lean returns a useful failure for the reverse proof. A fourth call uses the checked fact if relevant and the failing step, succeeds, and the controller assembles both implications and verifies the full statement. If the direct proof had succeeded immediately, it would have won. Report unused helper work and charge all calls already dispatched.

Freeze prompts and information access at each wave boundary. Distinguish agent identity, model invocation and retained conversation. Two calls to the same model are not two independent mathematical observations. Sort decisions by stable slot ID after settlement. Record completion order separately. Stop issuing work on acceptance or fault. Record unresolved in-flight calls even if cancelled. No duplicate generation to make a demonstration look collaborative.

**Sharing rules.** Store proposals, rejected scripts, diagnostics and checked lemmas as distinct event types. Failed attempts are feedback only. Until a lemma passes [the helper verifier](../server/lemmas.ts), it cannot enter another proof as an assumption. A consuming agent receives only allowed checked dependencies and a bounded failure summary. Log producer, consumer, visible evidence hashes, action before sharing and action taken. Never store hidden reasoning. Keep cross-campaign memory disabled for C1.

**Stop rule.** Fingerprint the statement, objective, normalized script and normalized diagnostic for duplicate detection. Preserve raw audit evidence separately. A repeat without new evidence retires that branch. After two distinct checked failures on one route without progress, switch once to a materially different affordable route or stop. A malformed response consumes a slot. Permit at most one targeted format correction if a specific validation error can be fixed and a final attempt remains. Do not retry a provider or checker failure as a mathematical repair.

### C1.3 · Budget and failure semantics

These are fixed limits for **one new development campaign**, applicable only within the delegated research scope. Earlier study and pilot allowances do not roll over. The roadmap itself launches nothing.

| Resource | C1 ceiling or rule |
| --- | --- |
| Scope | One selected development theorem. One live campaign across all retries, workers and restarts. |
| Calls | Six total. Count proposals, probes, planning, reviewer turns, repairs and synthesis. No model-generated ranking in C1. |
| Tokens | 120,000 reported tokens jointly. Count cached input once. Reserve at least 20,000 per admitted call, more if a conservative compatible estimate requires it. |
| Time | 1,200 elapsed seconds from live start, including target checks after launch, queueing, verification, pause, recovery and the independent proof replay. Log setup and offline rehearsals separately. |
| Concurrency | Up to three model calls, one isolated Lean worker. One shared scheduler and durable allowance. |
| Provider | Existing ChatGPT-authenticated Codex CLI, fixed model and medium effort. No paid API or provider fallback. Record observed settings separately from requested settings. |
| Rehearsal | Zero model proposals. One known verifier control, one incomplete proof control and deterministic scripted outcomes. Check a slow dependency after 20 minutes and change tactics if no new information emerges. |

**Admission invariant.** Before any dispatch atomically reserve the entire wave and protect a final whole-proof opportunity. For auxiliary work this includes one further model slot and its tokens, generation time, queued verification and two full checks. When a whole-proof candidate is already available, reserve its checks before discretionary work. Never double-count the protected final slot as spare capacity.

```text
admit only when
  used calls + outstanding calls + wave width + protected future calls <= call cap
  settled tokens + outstanding reserves + wave reserves + protected future tokens <= token cap
  remaining wall time >= generation bound + serial check bounds + protected future work + cleanup
```

Use the longest concurrent generation bound, sum serial verifier bounds and include queue drain. A protected future check is charged once. Start with 120 seconds per generation wave, 120 seconds per helper check, 180 seconds per full check and 30 seconds of cleanup. Rehearse on this machine before sealing, tighten subprocess timeouts to time left and reduce the width or defer if the bounds are unrealistic. Label these values as admission and timeout settings. Leave forecasts unknown until validated. Reject credit if the final check returns beyond the deadline even when the worker started on time.

**Worked admission case.** The opening direct attempt plus two helpers requires three reservations. Protecting one later synthesis call makes four slots and 80,000 reserved tokens at minimum. The pessimistic wall reservation is `120 + 180 + 2 × 120 + 120 + 2 × 180 + 30 = 1,050 seconds`. It includes the first generation wave, the initial direct check, two helper checks, future synthesis, final check and replay, and cleanup. If fewer than 1,050 seconds remain, reduce the wave or take a direct route. Do not shorten verification to force the wave through. On a direct win, skip pending helper checks and use protected time for replay. On a rejection, protect the decisive rejection replay before buying more work. Settlement replaces token holds with actual usage. Recompute the invariant at every boundary, including any proposed fourth call for a missing helper.

**Metering.** The CLI meters after the call. A final in-flight wave can overshoot the token allowance. Surface that risk before launch and include actual overage. If a strict token cap is mandatory and the adapter cannot guarantee it, refuse live dispatch. On unknown usage, overrun or mismatched settings, freeze new inference, settle what is known, quarantine the run from comparative credit and report why. Never substitute zero for missing usage.

**Recovery.** Persist the reservation before invoking the provider. Use a unique idempotency key per campaign, wave and slot. Store provider outcomes before proof checking. A crash after dispatch with unknown completion retains the charge and blocks automatic replay. Resume known-safe work from durable checkpoints without resetting any allowance. Preserve the original absolute deadline and reject clock regression. Stop and pause drain already started steps within the remaining limits. A request to stop takes precedence over resume. Only one controller may own a campaign.

### C1.4 · Adjudication and replay

Use separate fields for execution status, mathematical status, budget compliance, prior exposure and novelty review. Only one complete original statement can receive mathematical credit in C1.

| Terminal disposition | Required evidence | C1 interpretation |
| --- | --- | --- |
| `verified_in_budget` | Two independent accepted checks of identical solution bytes for the pinned original, charges reconciled, all caps met | Operational pass and one verified development proof |
| `stopped_with_evidence` | At least one live, well-formed whole-proof attempt rejected by Lean, all charges known, caps met, actionable stop rationale and independent audit of the rejection and decisions | Operational pass with zero proofs. Preserve the unresolved task. |
| `blocked_preflight`, `operator_stopped`, `interrupted`, `invalid_run` | Missing eligibility, manual intervention, all malformed outputs, exhausted time before a complete check, infrastructure faults, missing usage, accounting or replay failure | Incomplete campaign. Preserve evidence, repair offline and do not spend another live allowance automatically. |
| `outside_budget` | Late verification or any confirmed overrun | Report mathematical validity separately if established. Zero in-budget credit. |

For a stopped run, replay at least the decisive whole-proof rejection in a fresh worker and compare normalized diagnostic class and target. Recompute the stop from the event history. Reserve that audit if it is required for closure. A rejected tactic, timeout or budget exhaustion says nothing definitive about theorem truth or solvability. A manual solution opens a separate fork with its own attribution.

**Verification boundary.** Use the pinned Left to Solve checker on the complete submitted source, including the original statement guard and axiom audit. Use [certificate packaging](../server/evaluation.ts) and a second fresh worker under a different process to replay the same source. Reuse read-only, network-disabled, non-root Docker workers with their resource limits. Exclude placeholders, supplied answers, forbidden axioms, target self-reference and weaker surrogate statements. No host execution of generated Lean. A workspace proof or contest check cannot confer official credit. Keep native Std and Mathlib environments separate.

### C1.5 · Implementation map and contracts

| Requirement | Start here | Change needed |
| --- | --- | --- |
| C1.1 | [Targets](../server/forecast/targets.ts), [snapshot](../server/official.ts), [preflight](../benchmarks/forecast/preflight.ts) | Seal a ranked offer set with executable eligibility checks, hard exclusions and one selected target. |
| C1.2 | [Specialist decisions](../server/team.ts), [decomposition](../server/decomposition.ts), [allocation](../server/allocation.ts), [wave precedent](../benchmarks/minif2f/paired-waves.ts) | Adapt the serial planner and dependency frontier to a frozen wave. Prove that actual scheduling changes in response to evidence. |
| C1.3 | [Ledger](../server/forecast/ledger.ts), [guard](../server/forecast/guard.ts), [policy](../server/forecast/policy.ts), [adapter](../server/adapters.ts) | Bind all workers and replays to one campaign. Extend the existing reservation model where needed. Account for post-call metering and interrupt recovery. |
| C1.4 | [Helpers](../server/lemmas.ts), [official verification](../server/mathlib.ts), [review](../server/evaluation.ts) | Deliver a single verifiable claim, or independently reconstruct why no claim survived. |
| C1.5 | [Runner](../server/runner.ts), [forecast queue](../server/forecast/queue.ts), [workspace jobs](../server/workspace/jobs.ts), [server](../server/index.ts) | Introduce one campaign service. Reuse interfaces and avoid coupling a research run to browser state. Serialize access to the existing local runner. |
| C1.6 | [Overview](../src/Overview.tsx), [Experiments](../src/Research.tsx), [Forecast](../src/Forecast.tsx), [Graph](../src/Graph.tsx) | Provide launch, observation, controls, replay and final report. Keep manual edits separate. |

Implemented modules cover [selection](../server/campaign/manifest.ts), [decisions](../server/campaign/decide.ts), [recovery and admission](../server/campaign/controller.ts), [verification](../server/campaign/official.ts) and [audit](../server/campaign/audit.ts). The policy sees only settled waves. Each writer has one ephemeral, ChatGPT-authenticated Codex turn. Fixtures inject their own clock, writers and verifier. They cannot unlock a live campaign.

**Manifest example** · A conceptual public preset, expanded locally into a strict immutable manifest before live launch. All digests, selected IDs and actual settings are resolved locally. Reject unknown keys, missing pins, duplicates and non-finite bounds.

```json
{
  "schema": 1,
  "preset": "first",
  "mode": "development",
  "seed": "proofswarm-c1-01",
  "cohorts": ["Known", "Warmup"],
  "candidateCheckLimit": 3,
  "targetLimit": 1,
  "policy": "direct-plus-helpers-v1",
  "effort": "medium",
  "writers": 3,
  "verifiers": 1,
  "caps": { "calls": 6, "tokens": 120000, "seconds": 1200 },
  "reserveTokensPerCall": 20000,
  "memory": "within_campaign",
  "predictiveRouting": false,
  "allowSubmission": false
}
```

**Durable state.** Keep the existing ledger authoritative. Use ignored `.data/campaigns/<id>/` for derived views and private artifacts. An export must never be able to grant itself verified status.

| Record | Required fields |
| --- | --- |
| Manifest | Schema and campaign IDs, git revision, pins and image digest, model and role settings, policy and prompt hashes, seed, offer and exclusion digests, caps, reserve policy, start and deadline |
| Selection | Candidate and family IDs, cohort, statement/import/definition hashes, known exposure, alternatives, split result, cost evidence and abstention reasons |
| Decision | Monotonic sequence, parent digest, observed facts and visibility hashes, eligible actions, chosen action and reason, rejected alternative, remaining resources, protected reserve, next checkpoint |
| Attempt | Wave, slot, agent, role, objective and parent IDs, prompt digest, output classification, source digest, dependency IDs, timestamps by phase, reservation and settlement IDs, actual or unknown usage |
| Evidence | Source, pinned target, checker and environment identity, isolated worker IDs, receipt hashes, diagnostics, dependency and deletion outcomes, reproduction verdict |
| Report | Offered and selected counts, unique complete successes, unverified cases, total and per-role spend, concurrent wall and summed worker time, stop reason, open questions, next decision and independent audit result |

Persist a versioned event sequence with a digest chain. Rebuild state and report from the sealed manifest, ledger and receipts. Check all artifact hashes and event order. Bind the final digest to a separately retained local receipt. Explain the trust assumptions. A local hash chain alone does not authenticate a party able to replace every copy. Keep logs, model responses, credentials, private problems and evaluation outcomes out of Git. Export public evidence only through an explicit reviewed allowlist. Never auto-submit to Left to Solve or publish candidate discoveries.

### C1.6 · What the operator must see

Use one **Campaign** page as the main research entry point. The first screen must answer “What problem is this solving, why this one, and what happens next?” Keep the workspace and prior experiments accessible. Avoid changes to unrelated pages.

- **Before launch** show the exact formal goal and plain-language scope, catalogue status at the pinned revision, rejected alternatives, support for the proposed route, approval scope and hard versus metered limits. Label unsupported probability or time estimates `insufficient_evidence`.
- **While running** show distinct agent assignments, live versus queued work, actual proof dependencies, checked facts, diagnostic handoffs, running costs, deadline, reserved verification time, pause and stop. Each change of course links to evidence. A selected role or prompt is never displayed as mathematical progress.
- **At close** show the original claim, final status, complete proof or precise unresolved obstruction, replay result, actual spend and next justified action. Make the original source and sanitized audit view easy to inspect. A pending or failed recheck cannot display a verified badge.
- Use the same service through the `/api/campaigns` routes for preview, create, read, pause, resume, stop, export and replay. Bind start to manifest digest, explicit live consent and an idempotency key. Reject stale previews, simultaneous starts and cross-origin writes. Observe by sequence number so reconnecting cannot duplicate work. No automatic launch on page load or server restart.

## Acceptance tests

Write failing tests first. Use fixture providers for control flow, real isolated Lean for mathematical integrity and a real authorized writer only for T16. Preserve one small, reviewable evidence record per test. The IDs below are stable across architectural changes.

| ID | Test | Required result |
| --- | --- | --- |
| T01 | Preview the same snapshot twice, reverse its input order, then change one pin | Identical ranked IDs and selection for equivalent inputs. A changed pin invalidates the sealed plan. Zero model calls. |
| T02 | Include a reference, alias, exposed sibling, placeholder, answer-bearing prefix, reserved holdout and unsupported import | Exclude each with a reason and no solution text in prompts. Empty pool blocks. No silent fallback to a replay. |
| T03 | Submit the original target, an incomplete proof, a weaker substitute, a forbidden axiom and tampered bytes | Only a legitimate complete proof of the exact statement can pass. The incomplete control must reach an actual Lean rejection. |
| T04 | Supply a valid split, invalid helper type, target restatement, cycle and an unreachable node | Reject invalid routes before paying for descendants. A feasible whole-proof action survives. |
| T05 | Rehearse a direct win and a direct failure with two helpers | Direct success prevents further dispatch. In the other run two checked prerequisites compose into one replayed original. Count exactly one final. |
| T06 | Force a rejected branch, one useful handoff, and a duplicate with a different audit nonce | The next agent sees only authorized feedback. Log the changed action, retire duplicates and charge every purchase. |
| T07 | Change one synthetic observation while keeping the same initial seed | Verified prerequisite unlocks a descendant. A rejection leaves it blocked and redirects work or stops. A static script fails this test. |
| T08 | Reverse the order of responses in a three-writer wave and run competing launch requests | No cross-wave leakage or double reservation. Same decision for identical settled evidence. At most three writers and one verifier. |
| T09 | Try a planner with only a final slot left, then insufficient time for replay, then a late second check | Preserve the direct attempt, refuse an unaffordable launch and withhold late credit. Check time at return as well as dispatch. |
| T10 | Return missing token usage, an overrun, model drift, a malformed reply and a provider error | Charge exactly once, preserve unknowns and apply the specified stop policy. No paid fallback or automatic resubmission. |
| T11 | Crash before dispatch, after reservation, after response persistence and during replay. Pause through expiry and regress the clock | Recover known steps without re-generation. Uncertain dispatch blocks. No new allowance or extended deadline. |
| T12 | Replay a justified stop, an all-invalid campaign and a checker outage | Only the first passes as a completed unsolved campaign. The other two remain invalid or blocked. |
| T13 | Recompute the report in a new process with no credentials. Change a charge, source, parent digest, final receipt or dependency | Exact match on clean inputs. Every altered input fails closed. Replay adds zero model calls. |
| T14 | Close the browser, reload, open a second tab, pause and resume, stop during a wave, and try to apply a manual fix | No lost or duplicated work. Controls affect the same campaign. A manual amendment creates a separate attributable fork. |
| T15 | Walk through desktop and narrow mobile layouts with a fresh profile, disabled forecasts and missing login | Preview, limits, evidence, unknowns and actions remain legible. No implicit live work, overflow, console errors or leaked local data. |
| T16 | Start once from the sealed development manifest with real authenticated inference and the real official verifier | No manual math intervention. One eligible terminal outcome, complete spend reconciliation, independently replayed proof or decisive failure and an explicit account of which mechanisms actually ran. |

### Delivery order and definition of done

| Order | Work package | Exit evidence |
| --- | --- | --- |
| 1 | Inventory current code, reproduce the catalogue scan and check local dependencies. Freeze outcomes, resources and privacy boundaries. | Eligibility funnel, compatible control and a plan for the first changed decision. Stop early on a hard dependency. |
| 2 | Build one thin path through selection, ledger, writer adapter, official checking, report and replay. Use a scripted writer. | T01–T03, T09–T13. Prove success, exhausted search and fault are distinct before adding agents. |
| 3 | Add ready-node scheduling, bounded waves and handoffs. Keep the direct path operational. | T04–T08 and deterministic replay of the changed action. |
| 4 | Wire the service to the dashboard, lock the manifest, rehearse and run release checks. | T14–T15, clean local build, verifier-required suite, official controls and no-inference CI. |
| 5 | Run exactly one authorized development campaign. Follow the evidence to its terminal state. Independently replay and inspect the final report. | T16, local evidence index, campaign decision and revised roadmap. No hidden second attempt. |

Keep an acceptance table under `.data/campaigns/<id>/acceptance.md` with test ID, command, revision, fixture or live scope, observed outcome and evidence path. Use `npm run build`, `REQUIRE_VERIFIER=1 npm test`, `npm run doctor`, `npm run smoke -- --team`, `npm run mathlib:check` and the new no-inference rehearsal. Verify the existing workspace still passes `npm run workspace:check`. Extend the official workflow's path filters and exercise the campaign rehearsal with the pinned checker. Never run live inference in CI.

**C1 is complete only after T01–T16 pass.** A successful fixture, control, manual repair or interrupted live attempt cannot substitute for T16. A valid unsolved result closes the operational question and leaves the mathematical goal open. A direct win without sharing closes C1 and leaves cooperation unobserved. Record exactly which gates remain open. A real blocker leaves C1 incomplete even when all engineering tests pass.

## After the first campaign

Work in the order below. Check that each later experiment serves the delegated objective and fits the remaining budget. Plan their cheapest offline discriminators using C1 artifacts. Advance live work only under a new finite manifest for a decision its outcome can change. Keep discovery runs, development runs and untouched evaluations separate.

| Stage | Deliverable | Gate to advance | If the evidence fails |
| --- | --- | --- | --- |
| C2 · Demonstrate cooperation | An agent's checked mathematical result changes a different agent's proof of the same theorem. Track both a shared diagnostic and a proof dependency separately. | T17. Produce at least one live, cross-agent, deletion-dependent, twice-verified complete proof on a development target. A C1 result can satisfy this if all evidence already exists. | If no graph can engage, change the cohort or splitter offline. If plans repeatedly consume final opportunities, restore direct-first search. |
| C3 · Test the swarm | Compare a strong feedback-equipped writer against a coordinated team on matched unseen families. Include an independent team to isolate information sharing when affordable. | T18. Pass the prespecified comparison below before choosing a team by default. Record actual concurrency and feedback exposure. | Keep the cheaper validated writer. Publish an honest negative or inconclusive conclusion with its tested scope only. |
| C4 · Allocate intelligently | Show feasibility, measured costs, conditional success estimates, continuation advice and campaign allocation only where each is supported. | T19. Reuse G0–G4 below. Compare policy choices in shadow before enabling each independently. | Use observed costs, hard limits, stable priority and explicit unknowns. A model that changes no action is retired. |
| C5 · Reuse mathematics | Reverify a frozen library from earlier training problems. Retrieve only compatible lemmas. Compare cold and warm search under equal caps. | T20. Demonstrate relevant cross-target dependency first. Require independent evidence of incremental complete proofs before default retrieval. | Cancel an unexposed comparison. Keep the library available for inspection. Charge retrieval and verification even on misses. |
| C6 · Pursue an open problem | Select one responsibly scoped public open target and run a bounded campaign with the best justified policy. Produce an independent review packet. | T21. Require reproducible status checks, exact theorem identity and qualified review before making any novelty claim. | Keep the result as a checked partial result, known result, refutation candidate, or unresolved question. Never infer impossibility from a failed search. |

### T17–T21 · Scientific requirements

**If a stage fails.** Record which dependency is actually blocked. Without C2 evidence, exclude lemma-mediated performance claims and test diagnostic sharing only if there is a new mechanism worth measuring. Without a C3 gain, keep the single writer as the production comparator and allow cost measurement and a simple-policy discovery attempt. Without C4 support, use feasible deterministic ordering. Without C5 exposure, start cold. Never turn the six stages into a requirement to prove five positive hypotheses before tackling mathematical questions.

**T17 · Demonstrate an actual dependency.** Check the helper in the pinned import, record which agent authored it, verify that a second agent saw it and retain the final proof term or dependency evidence. Remove that helper and its dependent closure, keep unrelated declarations fixed and rerun the correct checker. Count only an expected missing-dependency failure. A timeout, malformed reconstruction or changed statement is inconclusive. A scripted composition demonstrates engineering. Label it separately from another writer consuming a lemma.

**T18 · Separate feedback, coordination and resource allocation.**

- Freeze the question, target generator, family links, exposure register, cohort proportions, solver version, prompts, effort, seed, budgets, primary horizon, planned sample, comparison, uncertainty procedure and stopping boundary before inspecting answers. Reconcile all offered targets including failures. Do not train or select on the evaluation set.
- **Primary comparison.** Compare one persistent writer allowed the same Lean diagnostics, tool access and budget with a team allowed shared feedback and checked helpers. Give the single writer a fair opportunity to plan and exploit its own previous work. Test the independent team with private histories to distinguish parallel exploration from coordination. To isolate allocation, compare rotation and adaptive selection under the same graph and sharing rules. Run only contrasts with a separate decision and enough capacity to distinguish them.
- Make the primary resource envelope identical per arm, including planning, preparation after launch, verification, retrieval, retries and final replay. Randomize arm order within independent family blocks. Prevent cross-arm writable state. Avoid competing for the same machine during measured comparisons. Report wall time, total worker time, calls and reported tokens. If a serial writer cannot consume its slot under the clock, label the result a wall-time comparison and perform a matched-call sensitivity analysis.
- Score unique twice-verified original statements divided by all offered statements. Report paired differences, discordant families, unknown outcomes, per-cohort results and a preregistered paired 95% interval at the independent family or portfolio level. If allocation couples outcomes, resample independent portfolios. Preserve interrupted blocks and bound conclusions with adverse missing-outcome assignments. Never turn repeated attempts into independent observations.
- Before live work, estimate attainable precision and power using a conservative range of discordance from development data. Use a predeclared exact or simulated paired design with at least 80% power for the chosen worthwhile effect at 5% significance, or label the plan exploratory and prohibit promotion. Specify multiplicity and sequential error control before any interim looks. Require at least a five-percentage-point observed lift, a paired 95% lower bound above zero, intact budgets and no prespecified cohort regression for a default change. Reproduce on a separately frozen cohort. Stop on non-exposure, integrity failure or mathematical futility under the sealed rule.

**T19 · Predict what is affordable and worth trying.** The estimand is success by a specified joint deadline and allowance for this solver and policy, conditional on information available now. It is never the probability a statement is mathematically true. Keep the [existing decision gates](predictive-search-roadmap.md#decision-gates) and [operator safeguards](predictive-search.md). Report scope, prediction coverage, calibration, uncertainty, abstentions, actual actions changed and measured regret where labels exist.

| Gate | Acceptance summary |
| --- | --- |
| G0 · Integrity | Reconcile or quarantine all records. No leakage, unexplained duplicates, ineligible credit or impossible comparison. |
| G1 · Cost | At least 30 independent held-out groups per displayed resource. Require p90 coverage of at least 85%. Beat the compatible lookup by the existing quantile-loss rule before replacing it. |
| G2 · Probability | Meet development and holdout class counts, at least 80% coverage, positive lower bound for Brier improvement and calibration gaps at most 0.10 in supported bins. |
| G3 · Stop | In shadow, save at least 15% of a resource without increasing the other, lose no observed later win and bound missed-win risk at 5% or less under the existing one-sided test. |
| G4 · Allocate | Beat the fixed writer prospectively on the entire offered pool, with the stated five-point lift, positive paired lower bound and no guard violations. Compare with cost-only ordering. |

The linked specification governs the full conjunction of requirements. Passing a cost gate does not enable probability estimates, adaptive stopping or ranking. Include a no-signal case, a shifted environment and an interrupted continuation in tests. Roll back to the simpler rule whenever evidence falls out of scope.

**T20 · Prove reuse before scaling memory.** First run [retrieval preflight](../benchmarks/team/preflight.ts) with the actual query, module, prompt limit and frozen snapshot. Log eligible, retrieved, rechecked, presented, referenced and deletion-dependent facts separately. Require one verified transfer across different development targets and an expected deletion failure. Freeze read-only training state per arm, isolate evaluation writes and retain all misses. Require a T18-quality comparison before generalizing a performance claim.

**T21 · Protect the distinction between verification and discovery.** A catalogue's `Open` label is a historical lead. Before live spending and again on success, check the current problem page, pinned declaration, hypotheses, known variants and primary literature. Record dates and links. Review equivalence to the intended informal statement, hidden assumptions, trivial instances and availability of an existing proof. Use a separate verifier process and an independent mathematician or qualified reviewer. Distinguish the parent conjecture, special case, reduction, new lemma and counterexample. A proof of a related proposition can be valuable but never closes its parent. Any publication, upstream submission or contact with others needs a separate explicit decision. A discovery campaign can use the best simple policy even if team superiority remains unproved.

## Decision log

### Freeze v3 for the [six-problem evaluation](swarm-panel.md)

Test for a theorem that the swarm solves and both controls miss. Preserve the pilot separately. Keep the search implementation, system prompts, tools, verification and per-problem allowances fixed. Balance all six method orders and distinguish a verified cross-writer dependency from a swarm-only win. Report total and uncached token counts separately before drawing conclusions about efficiency.

### Test [four persistent peers](swarm.md)

The selective policy required a checked split before a one-turn specialist could participate. That prevented peers from jointly discovering the split itself. Give all four writers the full problem from the start and let them share ideas and test results between rounds. Compare with four private histories and one strong persistent solo writer. Freeze the prompt text, two fresh targets and two-million-token budget per method. Count checked dependencies separately from communication. Preserve the earlier ledger, including its token overrun.

### Delegate routine research decisions

The user can delegate an objective across multiple experiments. The agent chooses finite limits when unspecified, reports them and proceeds. A change of code revision requires a new rehearsal. It does not require another user message when the design and cost remain within scope. Existing consent controls, closed ledgers and historical results stay intact.

### Reopen development for [v2 recovery](director.md)

The frozen comparison remains closed. The prior controller discarded a promising draft, confused fewer diagnostics with progress and sometimes disabled planning after an invalid submission. Give an AI director the mathematical choices and keep resource enforcement and acceptance in deterministic code. Rehearse on archived prefixes before live recovery. Preserve both independent openings for future fresh tasks. Record the evidence and decision to benchmark before dispatch. Record whether the director changed an attempt and whether a verified contribution survived dependency checks separately.


| ID | Initial decision | Reason and evidence that would change it |
| --- | --- | --- |
| D01 | Build a campaign around an existing official target first. | The [research mechanisms](research.md) and [editor](proof-workspace.md) already exist. Add a new backend only after a reproducible failure of the existing route. |
| D02 | Start with a known development problem. | It exercises the real checker and lets us diagnose failures cheaply. Reserve current open problems for C6, where status and novelty can be reviewed. |
| D03 | Keep one strong direct route and a protected final opportunity. | Helpers can consume an entire run. Require a replayed complete proof and a real dependency before expanding the planner. |
| D04 | Treat access to diagnostics as part of the baseline. | [The handoff comparison](paired-comparison.md) changes the information available. [The effort comparison](effort-comparison.md) asks a different question. A gain over a blind restart cannot establish a gain over a writer with feedback. |
| D05 | Reuse published methods selectively. | [DeepSeek-Prover-V2](https://arxiv.org/abs/2504.21801) motivates decomposition, [LEGO-Prover](https://arxiv.org/abs/2310.00656) motivates growing a checked library and [LeanDojo](https://arxiv.org/abs/2306.15626) motivates controlled retrieval evaluation. Test their relevant mechanisms under local constraints. Their benchmark results supply no expected ProofSwarm win rate. |
| D06 | Keep v1.5.0 stable and separate campaign stages from release numbers. | A product release and a scientific claim require different evidence. Preserve [the predictive specification](predictive-search-roadmap.md) and its deployment standards. |

### Check numerical assumptions before paying for formalization

Three empty proof bodies on the hyperperfect case left the witness unresolved. [Bounded numerical experiments](director.md#bounded-numerical-experiments) now let the director and writers test arithmetic claims. Two offline traversals found no exception through $10^{18}$. Keep the benchmark closed. Revisit this case when a new construction or factor restriction can change the search, and verify any candidate before allocating a formalization call.

### Execution discipline

- Before each milestone record the hypothesis, smallest discriminating test, predeclared decision rule, budget, expected observation and rollback. A change that cannot affect the next decision gets no experimental spend.
- If a mechanism cannot engage, retire that experiment immediately. If the result is inconclusive, calculate whether the remaining allowance can change the decision. After two inconclusive attempts without new evidence, stop tuning that hypothesis and switch mechanism or retain the baseline. Never reclassify a failed attempt as training success.
- Replace an implementation when a simpler option meets the same verification and acceptance criteria. Record the superseded ID, evidence, replacement, regression test and rollback. Preserve the original denominator and failures. Reset a changed comparison on fresh groups. No post hoc weakening of gates.
- Update at meaningful checkpoints with verified originals, unresolved targets, changed actions, actual resource consumption, dominant delay, next decision and an estimate based on observed throughput. Report engineering, CI and live campaign elapsed time separately. Do not use token counts as a proxy for elapsed time.
- Keep a sanitized status table here, detailed evidence locally and implementation changes on a reviewable feature branch. Commit and push coherent changes, verify applicable CI and keep `main` and tags unchanged through C1. Never serialize access tokens, hidden reasoning or private research data into public outputs.

| Stage | Current decision | Evidence required to close |
| --- | --- | --- |
| C1 | Operational gate closed on the feature branch. Detailed evidence stays local. | T01–T16, local audit and a written proceed, pivot or stop decision |
| C2 | T17 passed on one exposed development problem. The original proof used a checked lemma from a separate writer. | Compiled dependency and isolated deletion confirmed locally |
| C3 | One matched feasibility block audited and replayed. Retain the feedback-equipped solo writer as the comparator. | T18, independent families and replication before changing defaults |
| C4 | Abstain from prediction, use explicit reserves and measured costs. | T19 and per-capability gate decisions |
| C5 | Cold start. Test actual compatibility before any prospective memory comparison. | T20 and separate exposure and performance verdicts |
| C6 | No open-problem or publication authority. | T21 and independently reviewable mathematical evidence |

### Next decision · can the team earn its cost on new families?

**D26 · Close the [15-family comparison](final-panel-results.md).** Three separately sealed ledgers now cover all 45 assignments. The independent pair solved six, solo five and ProofSwarm three. The sole independent win over solo came after the six-call checkpoint. Thirteen specialist calls produced one checked helper and no verified original with attributable reuse. Keep solo as the reference, freeze feature work and close all live allowances. The interrupted Green 3 wave remains a separate expense with one unknown charge. The OEIS A247824 solo replacement used the remaining balance only.

**D25 · Close the frozen evaluation with an incomplete comparison.** The [final study](final-evaluation-results.md) stopped on a missing usage record after four of 15 complete families. The three strategies solved the same three problems. Independent proof replay succeeded. No specialist was dispatched and no full-panel inference is justified. Keep the persistent writer as the reference strategy, preserve the unused assignments and leave feature development frozen. The one-time binding is closed.

**D24 · Recover checked work from a rejected submission.** The [Hindman follow-up](hindman.md#verified-recovery) completed the original in two new calls. Independent replay and separate deletion checks confirmed contributions from both sessions. The reduction and signature list were selected offline. Test automatic extraction on the archived failure and negative controls before spending again. Preserve the rejection and require an independently checked dependency. Keep the matched three-strategy comparison gated until this works without target-specific selection.

**D23 · Separate a direct solve from evidence for restarting.** The [two-target pilot](pivot.md#live-pilot-results) verified one original in the initial session and stopped the other assignment before a mathematical submission. Neither run tested the fresh-writer mechanism. Check theorem signatures and the missing mathematical implication before funding another attempt. Preserve both outcomes and the existing rejection rules. Keep the three-arm comparison gated.

**D22 · Test a structural restart.** An unscored offline intervention bypassed the earlier bottleneck. Keep the intervention separate from autonomous results. The [next pilot](pivot.md) asks whether the controller can detect a stalled argument, generate a checked change of representation and direct a fresh writer to a different proof. Record each step independently. Keep unsuccessful assignments and refuse to infer an advantage from this pilot.

**D21 · Check what remains after local proofs.** The [partial writer](gap-selection.md#partial-upper-bound) delivered an attempt. The first extractor lost classical scope and missed errors after the initial blocks. Keep that stop closed. The [offline review](gap-selection.md#offline-review-of-the-rejected-upper-bound) recovered a verified local proof and identified three sufficient premises. Prioritize evidence that the hardest branch can be reduced further. Count independently verified local progress separately from solving the original and from collaboration.

**D20 · Separate submission failure from mathematical failure.** The [upper-bound recovery](gap-selection.md#upper-bound-specialist) stopped on two consecutive invalid responses. The old labels cannot identify the exact trigger. Preserve the checked construction and the unproved upper bound. First test whether a fresh writer can return an actual Lean attempt or explicitly abstain. Keep acceptance, abstention, format rejection and compiler rejection distinct. An increase in the budget needs evidence of progress on the mathematics.

**D19 · Carry the checked construction forward.** The [graph specialist](gap-selection.md#graph-construction-specialist) closed the constructive obligation. Independent replay confirmed the dependency in the conditional argument. Preserve the exact proof and focus any in-scope recovery on the unresolved upper bound. Rehearse assembly and both deletion controls before dispatch. Count cross-session reuse in the conditional proof separately from live cooperation and a complete original. This exposed example cannot support a performance claim.

**D18 · Distinguish a useful split from a solved subproblem.** The single-lemma pilot stalled before a handoff. [Offline review](gap-selection.md#offline-follow-up-on-two-independent-gaps) found a conditional proof using two independently stated prerequisites. Keep that review separate from the closed pilot. Before funding two writers or a larger comparison, test whether a specialist can discharge one of the two obligations under the same import. Count an original only after the other obligation is also proved, the assembly replays and both deletions fail for the expected reasons.

**D17 · Test whether the controller can choose the missing lemma.** The [selection pilot](gap-selection.md) separates archival coverage from prospective handoffs. The [counting recovery](specialist.md#prime-counting-specialist) is closed. Its input and mathematical direction were chosen during development. The controller can combine work across sessions, but this case leaves automatic selection untested. Keep the feedback-equipped solo writer as the comparator. Record mechanical assembly separately from a writer reading and using a checked lemma.

First replay rejected submissions in chronological order. Hide later repairs, outcomes and case-specific hints from the selector. Check whether it can isolate an independently useful statement, reject restatements of the original goal, and verify the continuation and its dependency while enough budget remains to close the gap. Record abstentions and failures across other families. If the rule only recognizes the development example, revise it offline. Require a fresh family, a frozen rule and a distinct budget for a prospective feasibility test. Keep T18 as the gate for performance claims.

**D16 · Test a weaker counting premise.** [The counting specialist](specialist.md#prime-counting-specialist) needs count increases along an unbounded sequence of prime endpoints. Lean checks that the earlier eventual assumption suffices and that the new formulation is equivalent to the original prime-pair task. A finite search can identify a useful combination of floor functions. Require the writer to justify the analytic estimates and close the entire lemma. A numerical margin, a conditional reduction and a change of notation each earn zero solution credit. Keep the original rejections and the new recovery separate.

**D15 · Change how witnesses are selected.** A fresh writer changed the proof and the scale of the search but reused the same prime ratio bounds. The earlier search missed the relevant cases. [Adaptive diagnosis](counterexamples.md#adaptive-diagnosis) now distinguishes repeated linear arguments from broader similarities in witness selection. Before committing another large budget, check whether a different construction reduces the original to a prerequisite a writer can actually prove. Even a replayed conditional proof leaves that question open. Keep this exposed case separate from the matched comparison.

**D14 · Test a failed inference before asking for another repair.** Two specialist attempts relied on invalid local implications. [Bounded counterexample detection](counterexamples.md) reconstructs arithmetic branches, checks concrete witnesses in Lean and redirects a funded follow-up toward stronger hypotheses or a different construction. Keep the original rejection. Require a verified full theorem before crediting a solution. Replay can establish which feedback would change. A prospective comparison is required to measure whether the writer uses it effectively.

**D13 · Check for a remaining lemma before ending a search.** A clipped diagnostic obscured an early routing decision. A later localized failure arrived after planning had closed. [Late delegation](specialist.md) recovers the diagnostic and tests a single closed prerequisite with the rest of the proof checked in advance. Retire repeated ineffective replies per writer. Keep this exposed recovery separate from the original study and require a new matched evaluation before changing the default.

**D12 · Start solo and require evidence before buying coordination.** The [solo-first experiment](solo-first.md) gives every strategy the same bounded reference repair. Measure when a stalled writer requests a checked split, whether another writer contributes a necessary fact and what that costs relative to staying solo. An early routing window missed a later plateau in development history. Include a final one-helper option before the six-call checkpoint and keep those historical examples outside prospective evidence.

**D11 · Test the value of one additional wave.** Keep the [Ramsey comparison and allocation review](left-to-solve-ladder.md#adaptive-call-allocation) separate. An interrupted strategy cannot establish a relative advantage. A verified reduction without a checked prerequisite cannot establish cooperation. Limit the new controller to offline evaluation until it can distinguish progress, an exhausted search and missing verifier evidence. Measure incremental solutions beyond the original checkpoint, including the cost of unsuccessful extensions. A future test must budget for the slowest checks before dispatch. Retain the fixed policy unless an in-scope comparison supports a change.

**D10 · Preserve interrupted comparisons.** The [Left to Solve pilot](left-to-solve-ladder.md) halted during verification. The original binding is closed and supports no policy comparison. Keep partial reductions as conditional theorems and audit unfinished arms separately. Recover useful diagnostics from clipped rejection logs, check repeated submissions within each private session and test formatting feedback before committing new compute. Keep the strong solo baseline and require a fresh decision before another live comparison.

**D09 · Test automatic composition before buying another writing turn.** The [three-strategy pilot](comparison.md) ran from an autonomous opening on a fresh development family. The audit reconstructed every reservation and charge, and independent replay reproduced the archived checks. The comparison shared an opening and varied several policy choices together. It cannot identify the effect of sharing alone. Keep the single-writer default and the independent parallel control. The allowance is closed.

When a writer has already supplied a checked continuation under one assumption, first test whether the separately verified lemma can fill that assumption mechanically. Keep retrospective controls outside the scored pilot. Before a prospective test, cover binder order, scope errors, mismatched lemmas and rejection of unused dependencies. Check the original twice, replay the upstream declaration, inspect the compiled dependency and delete only the lemma. Charge every check, including failures. Reserve a writer turn for cases where composition fails and the remaining budget allows it. Count an automatic assembly separately from a second writer completing the proof.

For a new comparison, freeze the policy and exposure register before dispatch. Keep unsuccessful splits in the denominator. Compare time to first verified proof, elapsed time through replay and total tokens, including an analysis at the same call count. Report verification latency separately. Apply T18 before scaling or promoting any policy.

### Historical decision · can a fresh problem support a matched comparison?

**D08 · Close the mechanism gate.** The [adaptive handoff](checked-handoff.md#adaptive-handoff-on-putnam-1963-b6) produced one live, twice-checked original with an independently replayed cross-writer dependency. Removing the helper alone broke the expected use. The helper passed on its first revision, so the extra repair rule remains untested in live search. The two sessions ran sequentially. Keep the earlier unsuccessful handoff in the record. Neither run estimates a speedup, a solve-rate gain or the effect of the extra turn.

**C3 feasibility.** The development split came from a previous failed proof. Before a matched pilot, show how to obtain the same opportunity on an unseen family without reviewing a historical solution. Freeze the splitter and count all offered families, including failures to split. Charge any model-assisted planning within the same limits. Give the persistent solo writer, independent writers and coordinated writers the same starting information, diagnostic access and joint resource ceiling. Preserve private histories across arms. Run the T18 power check before choosing a sample. An exploratory block can test feasibility only. No allowance carries forward.

### Historical decision · can one verified fact change another writer's proof?

Keep the original policy and its time limits frozen for replay. A checked split proves the plan is well typed. It does not establish that the prerequisites are affordable, useful or even attempted. Record the distinction in every report. If the full opening fails the 1,050-second admission threshold, preserve the fallback decision. An independent follow-up can address the cooperation question with two sequential calls.

Run `node benchmarks/campaign/gates.ts first --offline` on a complete local campaign. This validates the journal, tests whether an actual helper was necessary when applicable, and screens one additional statement per remaining split family with a serial, isolated verifier. The screen qualifies only simple definition names already in the statement. It checks exact type equality and recombination under assumptions without requesting proofs. A failed packet remains excluded. Missing or incompatible frozen training data leaves retrieval unsupported. This command has no writer path.

**D07 · Change the cooperation test.** Testing a two-helper launch alongside a direct writer makes exposure depend on setup latency. Keep the full C1 fallback for operational runs. For the next mechanism test, isolate a single prerequisite. The offline screen accepts only type identities and hypothetical recombinations. The transfer controller binds qualified names to the unchanged original, checks an incomplete control, and reserves the deletion worker before any new writer call. Never promote a screened statement to a verified result.

**C2 · One independently budgeted experiment.** Use the first feasible new development family in sealed order, after reconciling all exposure again. Never alter an earlier campaign. Require an incomplete control, exact pinned type, checked recombination and sufficient reserve. One writer attempts the first prerequisite in the locked graph. Only after Lean accepts it does the second writer receive the checked fact and attempt the original theorem. Count T17 only after two complete acceptances and an isolated deletion test producing the expected missing name. A scripted composition or a direct proof that ignores the helper earns no transfer credit.

**One-time allowance.** One target, two medium turns, 40,000 jointly reported tokens with post-call overshoot risk, one verifier and 20 elapsed minutes. Protect 930 seconds after preflight for two generations, one helper check, two full checks, one deletion check and cleanup. Stop before spending if that reserve fails. End on the first failed prerequisite, integrity issue, unknown usage, overrun or failed original. Never replace the target. A pass changes only the decision to investigate cooperation further.

### C2 operator runbook

These commands document the earlier transfer protocol. For the separate two-writer trials see [checked handoff](checked-handoff.md).

The [C2 controller](../server/campaign/transfer.ts) uses a separate one-time key in the same ledger and shares the runner with C1. The [input checks](../server/campaign/transfer-input.ts) require an intact C1 receipt, a matching frozen screen, identical inventory, the original family order and the current environment. The screen digest is the full 64-character value printed by the offline gate command. Preserve that original file. A later scan cannot renew an allowance.

```sh
# Both commands are offline. Supply the original digest in SCREEN.
npm run transfer -- preview --screen "$SCREEN"
npm run transfer -- rehearse --screen "$SCREEN"

# Use the printed MANIFEST only within scope and with an unused C2 budget.
npm run transfer -- start --manifest "$MANIFEST" --live --accept-reported-metering

# Inspect an existing experiment. These commands cannot start inference.
npm run transfer -- status
npm run transfer -- audit
npm run transfer -- replay
```

Run launch in the foreground. The campaign page shows the experiment separately from C1 and cannot dispatch another writer. A crash leaves the one-time binding in place. Do not relaunch or refund uncertain usage. A replay checks the archived bytes in fresh workers without changing the original verdict. Results, necessary definitions, worker receipts, and the event history stay in ignored local storage. See [the audit implementation](../server/campaign/transfer-evidence.ts) and [failure controls](../tests/transfer.test.ts).

**Definition checks.** A passing statement screen alone cannot establish that a writer will receive enough context. Rebuild only the referenced definitions and their dependencies in a separate namespace. Preserve the original result types, simple single-line abbreviations and a tightly limited adjacent `open` directive for `Filter` or `Real`. Require each reconstructed constant to equal the imported constant by `rfl`. Close that scope before testing the exact target and recombination. Do not insert these declarations into submitted proofs. Retain failed controls and check any change against previously passing inputs. A new offline control cannot reopen a closed experiment.

**Submission format.** Each new transfer manifest binds the tactic-only format. Both writers are told that the wrapper supplies `:= by`. The output schema excludes a standalone opening `by` while allowing `by_cases`, `by_contra` and nested blocks. Verify the schema digest and prompt against the reservation. Preserve the original prompt for older records. The independent validator still rejects malformed responses. Never strip a prefix, log rejected text, reissue a turn or substitute a new theorem.

**Interpretation.** An invalid format is a failure before the submitted proof reaches Lean. Record the writer and a bounded reason. The audit checks the decision and accounting. If there are no checked sources, replay reports `no_checked_source` with zero matches. This provides no evidence about proof validity. A helper rejection means the consumer never saw a fact. A rejected original means exposure occurred without a verified proof. A verified original with no necessary dependency earns only mathematical credit. Only a checked, used, deletion-dependent helper earns T17 credit. Never infer a performance advantage or a success rate from one observation. Review the local decision and record a bounded plan for any further in-scope inference.

**C3 feasibility.** The offline sensitivity calculation uses an exact two-sided paired test at 5% for a five-point lift. The grid varies assumed discordance, counts independent families only and reports rejection power. It is a planning calculation. It does not include replication, effect-size, missingness or cohort guard requirements for promotion. Do not fit an effect or discordance rate to one campaign.
