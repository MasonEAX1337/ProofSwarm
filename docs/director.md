# ProofSwarm v2 · Research director

**Development protocol.** Can an AI director recover from the failures that stopped the earlier cooperative solver? The [15-problem comparison](final-panel-results.md) remains closed. The independent pair solved six, solo solved five and v1 solved three. This work reopens development. The stable release stays at v1.5.

## Decisions

On a cold start, the controller gives two isolated writers the same statement. In a recovery run it starts at a sealed historical checkpoint. No competitor outputs, reference solutions or later attempts enter a model prompt. A fresh ChatGPT-authenticated Codex session reviews the evidence, remaining allowance and previous decisions. It can stop with a reason or choose one to three simultaneous assignments.

| Assignment | What it receives | What the controller can accept |
| --- | --- | --- |
| Explore | Original goal, definitions and a new brief, without draft cards | A complete original |
| Repair or integrate | Selected drafts, scoped definitions and available diagnostics | A complete original, including any inlined work |
| Challenge | Selected claims, witness or construction | An advisory objection or candidate to check |
| Decompose | Selected evidence | A checked conditional proof with one or two closed obligations |
| Lemma | The precise obligation and parent reduction, plus selected evidence | A separately checked lemma that can trigger assembly |

The director gives a short reason and selects evidence by ID. Each job gets a new session. Continuity comes from saved artifacts, so any prior branch can be revisited. The director can earmark a final odd call for one branch to get feedback without another planning charge. A request for help leaves the original draft available. A rejected format, repeated script, failed helper or shrinking error count cannot independently end the search. If the director proposes malformed instructions, record a direction failure. Never silently turn that into a mathematical stop.

The solver retains a canonical location-checked one-name repair, including projected references such as `.mpr`. Lean judges the edited script. A bounded divisor calculation can test small literal products for the two-hyperperfect definition and check membership in the proposed family. These are problem-specific hints. Prose, conjectures and numerical checks carry no proof authority.

## Verification and attribution

Run each submitted script in isolation. Check each successful lemma twice, then assemble only matching closed obligations from one reduction. A solution requires the original statement, fresh confirmation, separate-process replay of identical bytes and a failing blank control. For assembly, inspect the proof term and remove each lemma separately. Require the corresponding missing name. A direct proof with copied text receives no formal dependency credit. Keep archived contributions distinct from newly produced lemmas. A model reading a peer's draft is evidence of sharing, but it cannot establish a causal advantage.

Each wave reserves calls, time and 65,000 reported tokens per invocation before dispatch. Settlement charges measured usage from all sessions, even if the first writer wins. Report cached input separately and count reasoning inside output. Protect time for serial checks, confirmation, replay and deletions. A final wave can overshoot. Unknown usage, overrun, identity drift or an integrity fault halts dispatch across the study. Preserve interrupted reservations. There is no replacement, restart, paid fallback or automatic repeat.

## Retrospective checks

Run the controller tests on synthetic sessions in a clean checkout. The remaining commands need the original private ledgers, replay receipts, pinned Mathlib index and local workers.

```sh
node --test tests/director.test.ts
npm run director -- status
npm run director -- regression
npm run director -- rehearse
```

The offline regression checks the cooperative opening on all 15 assignments, including all 12 failures. It compares exact statement context, draft and first diagnostic transfer with a blind control. It also checks that ten distinct accepted independent originals can pass through the writer parser unchanged, including a mechanically corrected name. Those successful drafts are controls only. This tests evidence handling, not model judgment.

The rehearsal verifies the four pinned statements, rejection of deleted proofs and routine automation, and independent reproduction of the archived checks. Prefixes are fixed before any new inference.

| Development case | Cooperative calls visible | Decision to examine |
| --- | ---: | --- |
| Erdős 395 | 1 | Preserve the promising full draft and repair the root failure |
| Erdős 1111 | 3 | Recognize a duplicate unsupported argument and find a substantive alternative |
| MathOverflow 486451 | 3 | Reconsider whether the construction is viable after an invalid reply |
| Two-hyperperfect characterization | 6 | Keep the checked factor bound and distinguish a false witness from a Lean error |

Inspect the recorded decisions and submissions, including failures. Report verified originals, calls, measured tokens, elapsed and verifier time, and dependency evidence. Count the historical prefix separately. A promising proposal alone is insufficient. If the model repeats a refuted construction, loses a viable draft, or cannot deliver valid instructions, diagnose that mechanism before scaling.

## Live gate

Only separately authorized development recovery can use `npm run director -- start <rehearsal-digest>`. A rehearsal grants no spending authority. The CLI fixes the four cases above with at most five calls including direction, 325,000 reported tokens and two hours per case. Total ceilings are 20 calls, 1.3 million reported tokens and eight hours. Each stops at a verified result, director stop, invalid direction, operator stop or insufficient reserve. Use at most three writers and one isolated verifier. The CLI requires the exact clean revision and environment. The local dashboard reads the same ledger. Use `npm run director -- stop` to drain outstanding work and close without renewal.

After closure, `npm run director -- audit` reconstructs decisions, prompts, charges and queries without inference. `npm run director -- replay` additionally checks every recorded query in a separate process. Private artifacts remain under `.data`. Keep these exposed cases out of any fresh comparison. A future comparison needs a separate decision, matched solo and independent controls, and full coordination costs.
