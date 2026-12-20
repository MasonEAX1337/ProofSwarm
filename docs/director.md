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

## First recovery outcome

The [frozen implementation](https://github.com/MasonEAX1337/ProofSwarm/commit/d146fea4cc216c4253aba2d15bed03f233aa2e9d) recovered one proof. A session integrity fault stopped the study during its third assignment. Two cases reached mathematical outcomes. The fourth never started. These are exposed development cases and the [earlier comparison](final-panel-results.md) remains unchanged.

| Case | New outcome | Calls | Reported tokens | Elapsed |
| --- | --- | ---: | ---: | ---: |
| Erdős 395 | Verified after two directed repairs | 4 | 47,770 | 10m 36s |
| Erdős 1111 | Unsolved at the call limit | 5 | 118,059 | 17m 46s |
| MathOverflow 486451 | Interrupted before any new Lean verdict | 5 | 144,418 | 28m 51s |
| Two-hyperperfect characterization | Unopened | 0 | 0 | — |

Six director calls used 115,756 reported tokens. Eight writer calls used 194,491. The total of 310,247 includes 44,544 cached input tokens and 131,744 reasoning tokens. The three opened prefixes had already cost 152,407 tokens. Live elapsed time was 57m 13s including 11m 24s of verification. All calls settled.

The director preserved the Erdős 395 draft through a name correction and a second repair based on Lean feedback. The second writer used the first writer's draft. The result was a direct proof with no demonstrated dependency on a verified specialist lemma. On Erdős 1111 the director abandoned the unsupported contradiction. Its replacement construction still had type and arithmetic errors. On MathOverflow the director rejected the unsuitable witness, but neither initial response passed submission validation. The final session produced a message outside the expected final-answer phase. The adapter recorded the charge and stopped. The retained evidence cannot identify the exact phase or the two earlier validation errors.

After dispatch stopped, a separate offline review reconstructed the journal through the metered fault. All eight recorded Lean queries replayed independently, including confirmation of the recovered proof and its failing deletion control. The new commands require the private archive and a fully settled terminal integrity fault. They never resume the journal or mark it complete.

```sh
npm run director -- audit-interrupted
npm run director -- replay-interrupted
```

**Decision.** Hold the benchmark. Test the turn adapter with synthetic message sequences and retain bounded rejection categories before considering new inference. This recovery demonstrates draft reuse. It cannot establish a speed or solve-rate advantage over the controls.

## Recovery continuation protocol

The original interruption remains in its own ledger. Its final receipt covers 14 charged calls and 310,247 reported tokens. MathOverflow used all five of its calls, so another attempt is a separately funded replacement. The hyperperfect assignment was never dispatched. The two earlier mathematical outcomes are fixed.

Before live use, authenticate the original manifest, journal, terminal fault and independent replay. Preserve the exact cooperative prefixes, pinned environment, writer isolation, director choices, per-case limits, one verifier, controls and stopping rules. Exclude earlier known threads. The continuation has a single ledger for either permitted scope. One scope covers the untouched case alone and the other includes the replacement first. Selecting one consumes the only opening. Never transfer calls from an earlier solve or repair the prior ledger. Report both attempts and their costs separately.

The new protocol changes two failure paths.

- The adapter counts and discards explicit commentary and partial answers that precede a single final answer. Unknown phases, messages after a final, multiple finals, missing finals, changed identities, memory citations, external tools and mismatched accounting still fail closed. Only aggregate progress counts survive on a valid turn. The earlier fault did not identify the offending phase, so synthetic tests cannot prove its exact cause.
- The submission parser accepts one redundant outer Lean tactic introducer when indentation is unambiguous and drops an overlong optional note. It checks the entire resulting tactic body against the existing restrictions. Rejected submissions retain a bounded category for director feedback and replay. Their raw content is discarded. The original two format failures cannot be reclassified retrospectively.

The offline regression also feeds all ten independent positive controls through the revised parser with and without an outer tactic block. Both forms must reproduce the exact accepted bytes. Validate the changed revision with the isolated theorem controls and archived Lean queries before dispatch.

```sh
npm run director -- continuation status
npm run director -- continuation rehearse both
# For the single untouched assignment use "untouched" in place of "both".
```

Only an explicit matching grant permits `npm run director -- continuation start <rehearsal-digest>`. The ceiling is five calls, 325,000 tokens and two hours per selected case, including all planning and writing. The same prefix supports `stop`, `audit` and `replay`. The campaign dashboard keeps both ledgers separate. Review how many responses reached Lean, whether any progress events actually occurred, which mathematical obstacles remained and whether any solution required another writer's checked lemma. No new comparison is implied.

## Recovery continuation results

**One verified original and one unsolved case.** The [frozen continuation](https://github.com/MasonEAX1337/ProofSwarm/commit/315b989877473a3d09495600817382a516b311cb) closed without an integrity fault. It used eight calls, 241,246 reported tokens and 41m 58s of live elapsed time. Five Lean queries replayed independently after closure. Each case had its own ceiling of five calls, 325,000 tokens and two hours.

| Case | Outcome | Director + writer calls | New tokens | Elapsed | In Lean |
| --- | --- | ---: | ---: | ---: | ---: |
| MathOverflow 486451 | Verified | 1 + 2 | 98,592 | 21m 21s | 5m 38s |
| Two-hyperperfect characterization | Unsolved at call limit | 2 + 3 | 142,654 | 20m 37s | 0s |

**MathOverflow.** The director requested two independent constructions. Both reached Lean. One failed and the other passed twice, passed a separate replay and failed when the proof body was deleted. The first acceptance came after 19m 22s. The winning writer received no other writer's draft or checked lemma. This is a successful directed parallel search. The independent pair and solo writer also solved this problem in the [earlier comparison](final-panel-results.md).

**Hyperperfect numbers.** The director recognized the numerical witness as the remaining obstacle. It selected the archived checked bound for a specialist, sent another writer on a fresh approach, then assigned the last call to the unresolved witness. All three writer responses had empty tactic bodies. No new proof reached Lean. The recorded categories cannot tell us why the writers returned empty proofs. The study established neither a new witness nor a completed proof.

### Accounting and decision

Direction used 77,351 tokens and writing used 163,895. Of the 93,774 input tokens, 29,696 were cached. Output totaled 147,472 tokens including 137,482 reasoning tokens. All eight calls settled. No commentary or partial-answer events occurred, so this run did not exercise the new phase handling. The submission labels did identify the three empty bodies. The two unused MathOverflow calls did not transfer.

The interrupted attempt remains charged separately. MathOverflow cost 243,010 tokens across its two attempts. Across both recovery runs, including the interruption, the total was 22 calls, 551,493 tokens and 1h 39m 11s. These totals exclude prior development prefixes and subsequent offline review. They describe recovery on exposed problems with unequal opportunities. They do not change the original scores or establish a cooperation advantage.

**Next decision.** Test whether a bounded exact arithmetic search can supply a valid witness before allocating further model calls to formalization. Require the defining equality and exclusion from the proposed family before handing a candidate to a writer. Keep failed searches distinct from mathematical impossibility. Hold the larger benchmark.
