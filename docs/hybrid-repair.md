# Phase 14 · Route repairs using Lean error positions

A second error outside a proposed edit can prevent the original theorem from verifying. [Phase 13](diagnostic-repair.md) preserved the compiler's positions on ordinary rejected checks. This experiment uses those coordinates to choose the scope of a single repair. There is no extra Lean probe, model query or estimate of success.

## Rule and integration

Use [planRepair](../benchmarks/minif2f/hybrid-repair.ts) after an ordinary direct rejection from the bound benchmark checker. Check the panel, task and source identity. Skip successes, invalid submissions and inconclusive checks. Reject broken bindings. Route to the lemma body only if all errors map to one supported right-hand side of a top-level named typed `have` referenced later in the script. Require real coordinates. Missing, unsupported, ambiguous, crossing or legacy text-only errors go to a full-proof writer. A location does not establish that fixing the lemma is sufficient.

Both strategies see the original statement, failed script, compiler message and locations. For confined errors both receive the same uncertain hint. The hybrid writer supplies only tactics for the local proposition. Keep all surrounding text and the declared type fixed. The whole-proof writer may reuse or replace any tactics. Apply the normal guard to the fragment and assembled proof. A failed repair earns zero and never triggers another call. Only two matching isolated checks of the original theorem earn one credit.

This is an opt-in research strategy. Unrestricted repair remains the default. No deployment, new spending allowance, automated follow-up or per-task probability follows from the pilot.

## New prospective pilot

Use the next complete portfolio of 18 ProofNet-Verified families in the pinned [importer's](../benchmarks/minif2f/proofnet.ts) original order, immediately after the 72 previously exposed. Verify historical exposure, uniqueness, the statement-only panel and isolated Lean controls before model calls. Do not reuse existing attempts for scoring. Do not sample more families to get more switches. The previous rejections with positions serve as development checks only.

Give each problem one common fresh first attempt. Ask for explicit named typed lemmas when they help, with no mandatory decomposition. Freeze all decisions and hashes of the repair prompts before dispatching any repairs. Buy at most one repair per strategy per checked rejection. When both request the same full repair, purchase it once and charge it in full on both paths. When the actions differ, obtain two independent fresh turns. Do not share the two proposed fixes. If no actions differ, stop after routing. This measures the frequency of the opportunity and saves buying identical actions.

Run up to three concurrent writers with one serialized isolated verifier. Keep input order within stages. Run common probes, then matched groups of up to three differing decisions, then common fallback groups. Alternate which method runs first across differing groups with a seeded first order. Record startup, queue, verification and settlement on the wave clock. Charge common waves to both and separate waves only to their owner. Charge the full routing pass to hybrid. This is shared-work accounting and does not measure two independently deployed queues.

## Limits and decision

One signed-in ephemeral medium session per purchase, the same model, no tools, no paid API, no retries. Reserve 30,000 reported tokens per call including cached input. Allow 420 seconds for generation and 120 seconds per isolated check. At most 36 logical calls and 500,000 tokens per strategy, 54 physical calls and 700,000 tokens overall, one hour shared live time. Reserve all calls in the next group before dispatch, including both sides of any switch and 1,200 seconds per wave for a worst-case serialized verifier. Usage is metered after each turn. Halt on integrity, accounting or infrastructure failure. No restart or budget renewal. Incomplete work is descriptive.

Compare distinct verified targets with equal turn and token ceilings. Also count credits settled by 15 seconds per eligible repair on each accumulated repair clock, plus the common first-pass wins. Report total shared and incremental costs, switches, disagreements, invalid attempts and performance at the smaller realized active-time and token totals in stage order, stopping before the first unaffordable item. Do not compare times as if shared work were an independent replication.

This is a feasibility screen. With fewer than six switches, the pilot cannot support a larger comparison. Otherwise require a complete comparison, a strict deadline lead, no loss of equal-turn wins, at least 15% less active repair work and no increase in total tokens before considering an independent confirmation. These are exploratory thresholds. No efficacy test, retuning or automatic expansion on these data.

## Operation

Run `node benchmarks/minif2f/phase14.ts rehearse` without a provider. With the original private archives and a frozen copy of this protocol at `.data/phase14/registration.md`, run `phase14.ts seal` to pin inputs, environment, controls and budgets. Only `phase14.ts --live <digest>` starts the one-time pilot. Use `phase14.ts audit` to replay the journal without new model or Lean calls. Keep raw data and outputs local.
