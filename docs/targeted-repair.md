# Phase 12 · Targeted lemma repair versus whole-proof repair

Can a writer solve more of the **same failed problems** if it can replace just one lemma proof? This is a prospective, paired repair test on archived development inputs. It measures the choice of edit when a specific gap is already known. It cannot establish end-to-end performance on new problems.

[BlueprintRepair](https://arxiv.org/abs/2607.28110) constrains changes to explicit nodes. [Bounded compiler-guided repair](https://arxiv.org/abs/2610.26942) investigates local repairs during Lean search. Here the node is a failed local proposition in an ordinary tactic script. The harness can keep all surrounding tactics byte-for-byte fixed without a new blueprint language.

## Frozen inputs

Use checked direct rejections from the Phase 5–9 development journals, including follow-ups. Match original SHA-256 manifests and journal chains, statement, environment pins and exact Lean source. Exclude the two manually investigated [Phase 11](proof-progress.md) families and every unused target. Deduplicate sources, require an explicit top-level named `have` with a one-line typed header, and screen shorter diagnostics first with digest ties. Exclude resource limits, logs over 1,800 characters and those with more than one visible goal marker. Never use later repairs or final success to rank offers.

Lean locates the first failed tactic with recovery off, looking through an initial `classical` scope. On a single goal, conditionally check the untouched suffix under a temporary hypothesis of the declared proposition. Require an actual reference to the hypothesis, a kernel check in context, and a proposition distinct from True, False and the goal. Use the parser's UTF-8 source offsets to find an unambiguous edit. Never promote a conditional check. Keep the first eligible input per family. Stop at 36 families, 240 diagnostic checks or 900 seconds of checker work, reserving 60 seconds before each check. Stop after 60 checks if fewer than two families qualify.

## Contingency for scarce natural examples

If the archive yields 2–11 families, the natural comparison is feasibility-only. Before seeing any new answers, build a **separately scored controlled test** of a different question. Can the writer reconstruct one missing step of an argument known to work? Only use other exposed families from the same archives, excluding both manually studied families. Use the first eligible double-verified source and first named top-level lemma with a body of at least three nonempty indented lines followed by a reference to it. Replace only that body with a failing tactic. Withhold the original answer, note and all later work. Require a real rejection and diagnostic, and the same conditional check of the suffix as for a natural failure. Order by seeded source digest. Stop at 18 families, 32 candidates or 360 seconds of checking, reserving 120 seconds for each next candidate. Skip the controlled comparison if fewer than twelve qualify. Never combine the two counts or use a controlled win to justify deploying a natural repair policy.

The trigger depends only on sample size. Both assignments are sealed before any inference. Run natural cases first. Keep one global budget across both cohorts, charge each its own screening cost, and report each separately. The second test has its own stopping rule using the same thresholds. It is exploratory and cannot trigger replication automatically.

## Paired interventions

Freeze the entire selection, prompt hashes, assignment, machine and versions before any writer calls. Order families by a seeded digest and balance launch order within successive pairs of families. Each case gets two fresh, independent, ephemeral signed-in ChatGPT writers. They see the same theorem, original script, actual error, identified lemma and line numbers, and the same information that supplying it suffices. Neither sees the other answer, prior repairs, problem identity or reference proof.

- **Targeted** returns tactics for the local proposition only. Replace only the right-hand side of that `have`, preserving its name, type, prefix and suffix. Audit the splice and apply the ordinary guard to both fragment and full proof.
- **Whole** returns tactics for the entire theorem. It may preserve as much of the original proof as it wants, including making the very same local fix. This is a strong control for the value of restricting the edit.

One medium turn per arm per family, same model, JSON schema, 30,000 reported tokens including cached input, 420 seconds generation, 120 seconds per verification. Only two matching isolated Lean receipts for the full original target earn one credit. Invalid output, rejected proofs and resource limits keep their costs and receive zero. No retries, tools, paid API, model changes, sharing of answers or automatic promotion. Stop for missing usage, replay or integrity faults. Treat incomplete runs as descriptive only.

At most three concurrent writers with a single isolated verifier. Reserve full blocks of at most six pairs against 36 calls and 660,000 reported tokens per arm and a common 3,600-second live deadline. Reserve 1,200 seconds before each block and check the remaining deadline before dispatch. Post-call metering can overshoot. Report all costs including setup, invalid attempts, acquisition and independent rechecks separately. The comparison starts from a common archived rejection. Charge the full common screening time to both arms in the sensitivity comparison. Use the same seeded chronological order and stop at the first unaffordable turn under the smaller realized token and active-time totals jointly. No padding or substituting an easier task.

## Decision before live work

With two or more families run the paired test. Fewer than twelve pairs can establish feasibility only. Count target-only wins W, whole-only wins L, shared successes and shared misses. The primary difference is (W − L) / pairs. Test the targeted direction with the exact binomial tail at one half over discordances at completion only. Report a paired family bootstrap interval where supported. Never interpret ties or sparse data as equivalence.

No early positive decision. After at least twelve pairs, close at a block boundary if even winning every remaining pair cannot reach a ten percentage point gain and a one-sided tail at most 0.05. Withhold the primary tail on early stop. A larger independent replication requires completion, at least twelve pairs, both thresholds, positive lower bootstrap bound and a strictly positive lead at joint resource matching. Keep the current behavior otherwise.

## Operation

Run `node benchmarks/minif2f/targeted.ts` for isolated controls and `node benchmarks/minif2f/phase12.ts rehearse` for a synthetic three-lane trial. The private archive at `.data/phase12` contains the screen decision and original receipts. The one-time `targeted-panel.ts scan` writes immutable diagnostic records. `targeted-panel.ts audit` reconstructs eligibility offline. With the registered protocol in place, `phase12.ts seal` freezes a plan, `phase12.ts --live <digest>` consumes it once, and `phase12.ts audit` replays the comparison. Keep research inputs, calls, costs, results and proofs local.
