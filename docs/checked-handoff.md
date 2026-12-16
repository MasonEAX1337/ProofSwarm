# Can a second writer use a checked lemma?

This development experiment tests [T17](autonomous-research-roadmap.md#t17t21--scientific-requirements). The decision is whether to investigate cooperative search on new problems. One successful transfer can establish that the mechanism worked once. Estimating its effect on cost, speed or success requires a separate matched comparison.

## Fixed task and controls

The first pair in the archived Phase 13 schedule supplies one previously exposed PutnamBench problem. The standalone lemma comes from a named obligation in an earlier rejection. Bind both by digest. Reconstruct Phase 6 and Phase 13, check all seven recorded rejections, reconcile the exposure history and recover the exact declaration from the pinned archive. Exclude old scripts, informal descriptions and the historical continuation from both prompts. Keep all research artifacts local.

Without inference, require both goals to load and reject incomplete and simple automation attempts. Reproduce the archived rejection. Verify the earlier continuation under the proposed assumption and remove it to confirm the missing name. Test compiled proof inspection on a synthetic use and a synthetic non-use. Seal the receipts, policy files, pinned worker, revision, model, environment and limits. A conditional proof establishes sufficiency only.

## Dispatch

Use two separate ephemeral, tool-free ChatGPT Codex threads at extra-high effort and one serial Lean verifier. Writer A sees only the standalone statement and its imports and openings. Its proof must pass twice in fresh workers. Only then start writer B. Provide the exact original theorem, the name and type of the verified declaration and its source digest. Writer B supplies all tactics for the original. The verifier makes just the one checked declaration available. There is no other shared proof library or scripted continuation.

Each writer gets one submission and at most one revision after an ordinary Lean rejection. Only that writer receives its prior script and diagnostic feedback. Do not transfer unused turns between roles. Stop on success, two rejections in one role, invalid or duplicate output, unknown usage, drift, worker or replay faults, exhausted reserves or overrun. No alternative targets, fallback billing, automatic fault retries or renewed allowances.

The joint ceiling is four calls, 260,000 reported tokens and 7,200 seconds. Start the live clock at binding and record time through the external replay separately. Each call reserves 65,000 tokens and allows up to 900 seconds of generation. Require room for a subsequent consumer reservation before a helper dispatch. Require 5,000 seconds remaining for each helper turn and 3,050 for each consumer turn to protect checking and replay. Actual usage arrives after each call and can overshoot. Count cached input and count reasoning within output.

## Evidence

The [scheduler](../server/campaign/handoff.ts) and [CLI](../benchmarks/campaign/handoff.ts) share the solo reservation, accounting and verification path. A ledger status of `verified` records two accepted complete submissions of identical bytes in distinct workers. Withhold transfer credit pending the following independent checks.

- Reconstruct reservations, role transitions, prompt hashes, parent receipt, distinct writer identities, charges and source files. Recheck every checked submission in a fresh process without writer credentials.
- Reject a blank final proof with the helper present. Recheck the unchanged tactics in the original pinned declaration with the same helper and heartbeat limit.
- Inspect a separate copy of the compiled theorem for a reference to the helper constant. Remove the helper declaration, leaving the full consumer argument unchanged. It is the entire shared dependency graph. Require an explicit use and an expected missing identifier, including a projection of the name.
- Record an independently verified proof separately from a verified transfer. Require an in-budget independent replay for the primary result. Keep disagreements, timeouts and late checks visible. A later replay cannot replace the original record.

## Operation

In the original private checkout, check status first. Only an unused, separately authorized allowance permits the start command. A fresh clone can run the synthetic tests without access to research data.

```sh
node --test tests/handoff.test.ts tests/capability.test.ts tests/scaling.test.ts
npm run handoff -- status
npm run handoff -- rehearse
# Once with explicit permission for the sealed manifest
npm run handoff -- start "$MANIFEST" --live --accept-reported-metering
npm run handoff -- audit
# Separate process without writer credentials
npm run handoff -- replay
```
