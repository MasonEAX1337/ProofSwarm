# ProofSwarm v2 · Research director

**Development protocol.** Can an AI director recover from the failures that stopped the earlier cooperative solver? The [15-problem comparison](final-panel-results.md) remains closed. The independent pair solved six, solo solved five and v1 solved three. This work reopens development. The stable release stays at v1.5.

See the [matched tool experiment](tool-match.md) for the opt-in protocol where the director can run a program before choosing whether to commission a proof.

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

For development recovery within the [autonomous research policy](../AGENTS.md#autonomous-research-authority), use `npm run director -- start <rehearsal-digest>`. A rehearsal grants no spending authority. The CLI fixes the four cases above with at most five calls including direction, 325,000 reported tokens and two hours per case. Total ceilings are 20 calls, 1.3 million reported tokens and eight hours. Each stops at a verified result, director stop, invalid direction, operator stop or insufficient reserve. Use at most three writers and one isolated verifier. The CLI requires the exact clean revision and environment. The local dashboard reads the same ledger. Use `npm run director -- stop` to drain outstanding work and close without renewal.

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

After reconciling the remaining in-scope budget, use `npm run director -- continuation start <rehearsal-digest>`. The ceiling is five calls, 325,000 tokens and two hours per selected case, including all planning and writing. The same prefix supports `stop`, `audit` and `replay`. The campaign dashboard keeps both ledgers separate. Review how many responses reached Lean, whether any progress events actually occurred, which mathematical obstacles remained and whether any solution required another writer's checked lemma. No new comparison is implied.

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

## Bounded numerical experiments

**The hyperperfect case remains unsolved.** Two offline searches agreed on the five values satisfying the equation for $1 < n \le 10^{18}$. Every value belongs to the proposed family. The target asks for an exception, so none can finish the proof. This evidence covers a finite range only. It does not establish the universal statement or its negation.

| Test | Observation |
| --- | --- |
| Replay three archived numerical suggestions | Two fail the divisor equation. The third, 2,133, is a family member with $m=3$. |
| Direct proper-divisor sieve through 200,000 | Matches the search, including endpoint tests |
| Search by count of distinct primes through $10^{18}$ | 161,099,947 work steps in 5.58 seconds |
| Separate traversal of prime-power prefixes through $10^{18}$ | 37,906,190 visited prefixes in 9.38 seconds |
| Exact hits in both traversals | 21, 2,133, 19,521, 176,661 and 129,127,041, with $m=1,3,4,5,8$ respectively |

Times are from one local run. The traversals count different operations. Both use the divisor-sum identity and ordering of prime factors. The second uses its own sieve, an exact geometric bound and direct prime-power sums. The primary search also checks every hit by pairing divisors. These checks are computational. No candidate reached Lean, no additional model calls or tokens were used and no new cooperation was tested. The original ledgers remain closed.

### Reproduce offline

Use Node.js 24.6+ with installed dependencies. The benchmark runs both traversals. Only the archive command needs the local sealed continuation history.

```sh
npm run experiment -- benchmark
npm run experiment -- archive
npm run experiment -- '{"kind":"check","n":"2133"}'
npm run experiment -- '{"kind":"search","limit":"1000000","steps":100000}'
npm run experiment -- '{"kind":"counterexample","vars":["x"],"premises":[["lt",0,"x"]],"goal":["lt","x",4],"steps":64}'
node --test tests/experiments.test.ts
```

### What the agents can ask

Phase-aware plans can opt into a campaign-wide request and work limit. The configured recovery design allows six requests and 200 million steps total. It pins the archived target by digest and requests an opening search with up to 165 million steps before the first director decision on that target. The opening draws on the same pool. Existing plans without this field retain their original prompts. A closed run cannot fund a new one.

- A director can put `experiment` followed by a space and one JSON object on the first line of a job brief. The controller runs it before dispatch and attaches the result to that job. A sibling gets no copy.
- A writer can put the same request in `finding` with an empty proof and no facts. This consumes a normal writer call. The next decision can use the result. There is no automatic follow-up call.
- `check` accepts positive decimal strings through $10^{12}$. `search` accepts an inclusive upper bound through $10^{18}$. `counterexample` uses the existing typed arithmetic evaluator on up to six naturals in 0 through 64 with a maximum of 10,000 nodes. The example above returns $x=4$.
- The interface accepts data only. The ledger records requests, results, steps and timestamps. Audit recomputes the results and reconstructs the prompts. A completed search with no witness is distinct from depletion, unsupported arithmetic or a denied request. Numerical results are advisory. They cannot certify a lemma, prove a goal or earn cooperation credit.

### Why the range is searchable

For $n>1$, let $\sigma(n)$ include $n$ itself. The target equation becomes $2\sigma(n)=3n+1$, so $n$ is odd. Write a prefix of its increasing prime powers as $A$, put $B=2\sigma(A)$ and $D=3A-B$. When appending copies of a new prime $q$, the residual starts at $D$ and each copy sends $d$ to $qd-B$ with the same prefix $B$. The final residual must be $-1$. A nonpositive residual before the end makes that impossible. Also, for a prefix of complete prime powers, $B$ divides the final divisor sum doubled, so it must be coprime to $3n$.

For the final prime to exponent one, $q=(B-1)/D$. For a repeated final prime, the first residual must lie strictly between zero and $D$, since a nondecreasing residual could never reach $-1$. Hence only $q=\lfloor B/D\rfloor+1$ needs testing in that case. The search checks integrality, primality, ordering, powers and the inclusive size bound.

If $k$ distinct primes remain and the smallest is $p$, their combined divisor-sum ratio is below $(p/(p-1))^k$. Reaching the target requires $(1-1/p)^k < B/(3A)$. Bernoulli's inequality gives $pD<3Ak$. When $k\ge3$, $p^3\le n$. When $k=2$, $p<6A$ and $Ap^2\le n$, so $p^3<6n$. A sieve through two million therefore covers all nonterminal primes in this range. The control also enumerates repeated last primes directly, for which $p<3A$ and $Ap^2\le n$.

**Next decision.** Hold further formalization calls on this case. Pursue a structural construction or a new restriction on possible factors beyond the checked range. Require an independently checked divisor sum and family exclusion before asking a writer to formalize a numerical witness.

## Structural investigation

**Decision.** Can ProofSwarm derive a restriction on a putative two-hyperperfect exception, or produce a concrete candidate that survives independent arithmetic checks? This is an exposed development problem. Keep numerical evidence separate from formal verification and comparison scores.

### Offline protocol

Run `npm run experiment -- structural` to generate the factor patterns and repeat both searches without a model. The compact JSON digest covers deterministic outputs. The default ceiling is 200 million work steps across three procedures. Work counters have different meanings across procedures and do not estimate model tokens.

When a structural survey runs out of work while validating an integer equality, the offline command now includes the unfinished tuple in `pendingValidations`. Its separate `pendingDigest` lets reviewers reproduce that list while the original `data` and `digest` remain comparable to the frozen survey. A cap during enumeration leaves no pending tuple. Review these records before opening a new research direction. Recheck every claimed prime, the proper divisor sum and the family condition. An unverified tuple does not count as a candidate, an exclusion or a verified proof. Keep this output private.

1. Partition $n$ as $3^a$ times strictly increasing prime bases above three with positive exponents. Generate ordered exponent lists up to a total of seven prime factors including repetitions and copies of three. A pure power of three gives $2\sigma(n)=3n-1$ and cannot qualify. For each pattern, propagate pairs of possible residues for $n$ and $\sigma(n)$ modulo small integers. Discard a pattern only if no state satisfies the equation. Traverse all remaining intervals using the prefix bounds above. No size limit applies to this stage. Test a hit by trial division of the bases and an independent enumeration of the proper divisors.
2. Independently traverse increasing prime powers without generating exponent patterns first. With $k$ remaining factors counted with multiplicity and least base $p$, their gain in the divisor-sum ratio is at most $(1+1/p)^k$. This follows by bounding the geometric sum for each exponent by the binomial expansion. Close the last single factor by exact division. Require complete status and identical hit lists before using the result in a prompt.
3. Generate a broader survey of ordered exponents with separate branches for numbers divisible by three and those coprime to three. Test congruences first, then use bounded prime intervals. Reallocate unused work across the remaining patterns. Generate the orbit of the divisor-sum recurrence modulo three until a state repeats. Preserve the full transition cycle and distinguish truncated intervals from completed searches.

A single request can be reproduced with the following command.

```sh
npm run experiment -- '{"kind":"shape","three":[1,8],"powers":[1,2],"width":128,"steps":1000000}'
```

The two endpoints of `three` specify the inclusive exponent range. The other powers appear in order of increasing prime base. Width counts integers starting at the first permitted nonfinal base at each level. An optional offset skips integers at the first nonfinal level. A skipped or truncated interval returns `window` unless a candidate or work stop intervenes. A modular exclusion applies only to the specified pattern and exponent range. No finite survey excludes every exception.

### Automatic candidate recovery

Run the original structural survey and follow its interrupted validations through to a checked original with one command. This offline director action uses the shared runner lock. It needs the [isolated official checker](mathlib.md#run-the-checker), Node dependencies and a Python environment for certificate proposals. It needs no model credentials, writer allowance or private history.

```sh
mkdir -p .data/forecast
python3 -m venv .data/certificates-env
.data/certificates-env/bin/python -Im pip install sympy==1.14.0
npm run director -- structural recover
```

1. Recompute the original three searches with the same allocation. Require both multiplicity traversals to finish and agree. Match the original survey digest, including every partial window. Collect interrupted validations separately. The digest contains no instructions for selecting a candidate.
2. Process leads in search order. Check the exponent pattern, ordered bases, product and sum equation before attempting certification. Use trial division below 1,000. For larger bases, a bounded SymPy subprocess proposes recursive Lucas certificates from the bases alone. Verify the dependencies and modular identities with exact integers, enumerate the divisors independently and filter out members of the proposed family.
3. For a surviving factorization with at least two distinct prime bases above three, generate a tactic proof of the exact imported target. The template proves primality, combines divisor sums of coprime prime powers, then derives a contradiction from two distinct primes dividing the one permitted prime. This template was developed after exposure to the known solution. It is specific to this characterization.
4. Store the source before checking it. Require three official acceptances in different workers, including independent processes reading the archived bytes. A fourth worker must reject deletion with unsolved goals. Require distinct worker IDs and audit nonces, pinned checker versions and unchanged source hashes. Keep all receipts under `.data/campaigns/checks/structural-recovery/`.

A proposal has 15 seconds and 256 KiB of output, at most 80 certificate nodes and 64 factors per node. The numerical checks allow 40 digits per base, 256 digits for the product and at most 65,536 divisors. A missing certificate, an unsupported shape or exhaustion leaves that lead unresolved. A malformed certificate, worker fault, rejection or integrity failure stops the run and preserves the records. The recovery work is additional to the original search allowance. The original budget stops, ledger and scores stay fixed.

`verified` describes this offline replay on an exposed development problem. The AI director makes no live decisions here. Autonomous execution of a programmed proof strategy establishes neither independent mathematical discovery nor a benefit from cooperation.

### Lean controls

With the pinned local history, `npm run director -- structural certificates` generates finite congruence checks for the small patterns eliminated modulo three. It combines them into a single helper under the exact two-hyperperfect hypothesis, checks the source, independently replays the same bytes and tests deletion in a third isolated worker. Receipts stay local. The helper compares the divisor sum with geometric sums on nonzero residues. Applying those identities to prime factorizations still requires a multiplicativity argument. It does not certify the two enumeration algorithms or prove the original.

### Live protocol

`npm run director -- structural status` reads the separate one-time ledger. `npm run director -- structural rehearse` requires private history. It authenticates the prior journals and replay, recomputes the offline study, checks the exact target and runs isolated controls. The sealed plan excludes prior sessions and supplies only the pinned statement and summarized evidence.

Only the sealed `npm run director -- structural start <seal>` command may use inference within this scope. The proposed ceiling is six calls including direction, 390,000 reported tokens and two hours. Use ChatGPT-authenticated Codex only, up to three concurrent writers and one verifier. Reserve each wave and allow post-call metering. Preserve the existing integrity and accounting stops. Stop on a checked numerical candidate, a director stop, invalid direction, operator stop or insufficient reserve. No retries or substitutions.

The director assigns challenges to develop and test structural arguments. Each writer may return one data-only experiment and a short explanation. The director can share selected results in another round. The live arithmetic pool permits eight requests and 200 million steps. A proof assignment is outside this investigation. Audit recomputes the offline evidence and all subsequent experiments. Use the same command prefix for `stop`, `audit` and `replay`. A candidate requires independent review and a separate formalization decision. No automated publication.

## Symbolic investigation

The research decision is whether an agent can turn a proposed equation into a checked restriction that informs the next assignment. The solver takes an equation and optional residue assumptions. It derives the conclusion and generates the Lean tactics. A writer still has to explain why the equation applies to its branch. A checked conditional lemma alone earns no credit for the original theorem or for cooperation.

### Try it offline

```sh
npm run experiment -- 'derive {"numerator":"y^2+x","denominator":"2*y+x"}'
npm run experiment -- 'derive {"numerator":"y^2+x^2+1","denominator":"x*y+1","residues":[6,2,3]}'
node --test tests/symbolic.test.ts tests/director.test.ts
```

The preview returns an **unverified** statement and proof. The second example has an actual solution at $x=2,y=3,q=2$. With the original private history and isolated verifier installed, `npm run director -- structural derive` authenticates the closed structural run and reconstructs a two-base equation from its completed shape metadata. It uses a developer-supplied change of variables and derives the residue class from the geometric sums. The algebra input excludes archived prose, the reported conclusion and the earlier hand-written proof. The archive is an exposed regression case. No inference or new ledger allowance is involved.

### What the engine supports

A challenge writer can put `derive` and a JSON object on the first line of its finding. It supplies no Lean code. An optional second line explains the mapping to the problem. Use integer polynomials in $x,y$, explicit multiplication, parentheses, addition, subtraction and small positive powers. Expressions are bounded to 180 characters, 96 tokens, exponents through six, intermediate total degree through twelve and coefficient magnitude through $10^{15}$. Unsupported requests consume a symbolic slot and receive a failed card.

- The equation is $M(x,y)=D(x,y)q$ over integers. The denominator must be linear in $y$. Exact polynomial elimination maintains $SM=QD+F$ until $F$ contains only $x$. Consequently $D$ divides $F$. This is a necessary condition. The algorithm does not assume an inverse for the leading coefficient.
- Optional `residues` specify $[m,a,b]$ for $x=mk+a$ and $y=ml+b$, with $k,l$ nonnegative and $1\le a,b<m\le24$. The bound method requires positive polynomials $D=1+xL$ and $F=D+xH$, with $D$ congruent to one modulo $m$. From $F=Du$ one obtains $H=Dt$ for $t=H-L(u-1)$. Positivity implies $t\ge0$. If $H$ has positive residue $r$ then $t\ge r$, hence $H\ge rD$. The engine declines unsupported normal forms and trivial bounds. It does not infer that the hypotheses are satisfiable.
- The proof generator prints from canonical polynomial coefficients. It never interpolates writer-supplied syntax into Lean. Each successful helper needs an isolated check, an independent check of identical bytes and an unsolved goal after proof deletion. All three must use distinct workers. The controller reserves time for all three before starting. The next director receives the exact implications and source digest on a `symbolic_checked` card. Peer access requires a selected source. Failed or denied requests carry no proof authority. Audit recomputes the derivation, source bytes, results and prompt chain. Replay also reruns the Lean checks.

### Closed symbolic pilot

The one-time symbolic plan used the same exposed target with fresh threads. The ceiling was four ChatGPT-only calls including the director, 260,000 reported tokens, two hours and two symbolic slots. The second director and writer received a verified conditional restriction. The original remains unsolved. Inspect with `npm run director -- symbolic status` or use `audit` and `replay` with private history.

## Automatic strategy evaluation

The symbolic pilot closed after four calls. A director and a writer requested the same counterexample test. The original parser treated both requests as prose because two constants exceeded its literal limit. The director also proposed a search over divisor pairs. Generating every pair took longer locally than the existing search on this branch. The replacement below visits only admissible values in the requested interval. No original proof or formal cooperation credit follows from these numerical checks.

### Request handling

New director manifests with numerical tools and the standalone experiment CLI use `adaptive-v1`. Historical manifests omit the policy and retain their original parsing, prompts, step counts and audit digests. A closed ledger stays closed.

A correctly placed `experiment ` line receives a result, an explicit denial or a diagnostic. An invalid request takes one available request slot and no search steps. The controller does not automatically retry it. A director's diagnostic goes to its assigned writer. A writer's diagnostic appears in the next decision. The dashboard counts unsupported requests as incomplete.

Counterexamples accept ordinary nonnegative JSON integer literals through 9,007,199,254,740,991. Safe literals above 100,000 are rewritten as exact sums and products in base 10,000. The expanded expression must fit the original 320-node and depth limits. Fractions, exponential notation, unsafe integers and malformed requests are rejected. The bounds on variables, search nodes, primality and campaign work still apply.

### How selection works

For a prefix with $B=2\sigma(A)$ and $D=3A-B>0$, consider two remaining primes $3<y<q$ with exponents one. Then $y=1$ modulo six because the divisor sum cannot vanish modulo three. The two filters test the same necessary conditions before the original checks run.

- **Residue filter.** Step through allowable values of $y$ and test whether $(B(y+1)-1)/(Dy-B)$ is an integer greater than $y$.
- **Divisor-pair filter.** Scan possible smaller divisors $d=Dy-B$ of $P=B^2+D(B-1)$ in increasing order. Stop at $d^2\ge P$. Require both $d$ dividing $P$ and $D$ dividing $P/d+B$. The second test protects against a spurious converse when $D$ and $B$ share a factor.

The controller keeps the direct search for other exponent patterns and intervals shorter than 96 integers. At the first eligible interval it compares the direct equation and both filters on the same 24 integers. It stops on any disagreement about the ordered candidates. Every sample step and the subsequent search count toward the same request and campaign limits. The cheapest filter must save enough projected iterations over four sample lengths to pay for all three probes. Ties favor the residue test. The decision applies only to eligible intervals within this request. The original ordering, window, offset, primality checks, independent proper-divisor sum and incomplete statuses remain in force. Steps measure bounded work. Elapsed time is measured separately.

### Reproduce offline

```sh
npm run experiment -- '{"kind":"counterexample","vars":["d"],"premises":[["eq","d",3]],"goal":["eq",["mod",400000000003,"d"],0],"steps":50}'
npm run experiment -- '{"kind":"shape","three":[4,4],"powers":[1,1,1],"width":12000,"steps":100000}'
npm run experiment -- 'compare {"kind":"shape","three":[4,4],"powers":[1,1,1],"width":12000,"steps":100000}'
node --test tests/terminal-strategy.test.ts tests/director.test.ts
```

The comparison runs the original scan, each filter separately and the automatic policy under identical per-run caps. Each method gets a warm-up and eight measured repetitions in rotating order. It checks deterministic outcomes, hashes the ordered integer factor tuples before primality validation and compares the traces, hits and truncations of all methods that finish their requested work. A completed window still says nothing about the untested range. A budget stop cannot be used as a negative result.

The local recommendation favors coverage when automatic search finishes and the original exhausts its budget. It abstains if automatic search runs out. At matched coverage, a challenger must beat the current choice by more than 15% in at least six of eight rounds. This engineering threshold is not a significance test. Timings never change sealed decisions.

With the original private history, run `npm run director -- symbolic evaluate`. It authenticates and audits the closed campaign, exercises both missed requests separately, and compares the original window, an expanded window, a 100,000-step control and all compatible incomplete windows from the sealed survey. Raw timings and traces stay under `.data/campaigns/checks/director-v2`. No model session or new allowance is involved.

## Unresolved branch campaign

The question is whether a fresh director using the corrected tools can produce a mathematical result on a previously unfinished case. The prior survey recorded incomplete windows for exponent lists 1311, 3111 and 411. Each digit describes one increasing prime above three. The exponent of three ranges from 2 through 21. Before dispatch, reproduce the old width-128 truncation separately for every one of the 60 cases. Exclude exponent one because a separate multiplicity search already covered it.

The plan gives the director the pinned theorem, prior survey summary, permitted cases and tools. It withholds previous session histories, draft arguments and the answers to the new searches. The director chooses the approach, assignments and numerical intervals. Use the adaptive policy, two symbolic slots, eight numerical slots and 200 million shared numerical steps. Shape requests must match the scope. Bounded counterexamples are allowed. Preserve all prior safeguards, including one verifier, fresh sessions, no paid fallback and no automatic retry.

The separate allowance is at most six ChatGPT-authenticated calls including direction, 390,000 reported tokens and 7,200 seconds. Meter after each wave with possible final-wave overshoot. Stop on a checked candidate, director stop, invalid direction, operator stop, inadequate reserve, unknown usage, overrun or integrity failure. No replacement campaign. Use the `npm run director -- branches` prefix with `status`, `rehearse`, `start <seal>`, `stop`, `audit` or `replay`. Only the one-time sealed start can spend the grant.

Score each distinct exponent and pattern once. A search can finish individual exponents before a later truncation or budget stop. Require a complete range with no skipped prefix for each credited exponent. On replay, independently traverse only those finished cases using a separate bound on the ratio of the divisor sum to the number, without either adaptive filter or the survey's modular pruning. Allow up to 30 million review steps per case and 200 million total. A review that runs out of work is inconclusive. A disagreement requires investigation.

Report checked candidates, independently reproduced numerical exclusions, relevant checked conditional lemmas and unverified deductions separately. A wider incomplete scan earns no exclusion. Neither finite coverage nor a conditional lemma proves the characterization. A candidate needs separate review before formalization. A single exposed campaign cannot establish a speed advantage, novelty or causal benefits from cooperation.

## Independent follow-up and general exclusions

Run `npm run director -- branches finish-review` offline with the original private history. Authenticate the frozen manifest, ledger, replay and review. Leave the original score intact. Revisit only cases where the independent review reached its cap, with the same ceilings of 30 million steps per case and 200 million overall. A hit conflicts with the earlier search and halts the follow-up. Record a fresh receipt for this separate calculation.

For a prefix A with divisor sum S and D = 3A − 2S > 0, the next nonfinal prime p must satisfy pD > 2S. Otherwise multiplying the divisor ratio by even 1 + 1/p reaches 3/2 before the final prime. Adding that prime makes the excess in twice the divisor sum over three times the number greater than one. Start at the first odd integer above both the previous prime and floor(2S/D). Retain the independent upper bound. With two bases left, compute the formal geometric sum for each possible penultimate base before testing primality. Require exact integral division for the final base, strict order, the original identity and exact primality of both bases. This avoids most trial division and uses no modular sieve, strategy selection or window. A budget stop remains inconclusive.

The next hypothesis is that the director can derive a general exclusion for an entire ordered pattern among 411, 1311 and 3111 for all exponents of three from two onward. Require the follow-up to finish without a hit before opening the new study. Give fresh sessions the original statement, prior survey and finite coverage only. Withhold old arguments. Let the director choose the mathematics and ask for a skeptical review of its strongest result. Challenge findings can be up to 8,000 characters in this study to accommodate full arguments. Experiment and symbolic request bounds remain unchanged.

- Credit a whole pattern only for a valid derivation covering every allowed exponent and all ordered primes. Check boundary cases and any conversion from the original identity.
- Report a narrower infinite subfamily separately. Show that its hypotheses describe a nonempty family for unbounded exponents and that the deduction goes beyond prior restrictions. State the surviving cases.
- Finite tests, unsupported steps and the restatement of a known restriction earn no general exclusion. Record informal arguments, independently checked calculations and replayed Lean statements separately. Preserve any gap. Do not attribute formal cooperation from shared prose.

Use `npm run director -- families` with `status`, `rehearse`, `start <seal>`, `stop`, `audit` or `replay`. The separate proposed allowance is eight calls including direction, 520,000 reported tokens and two hours. Check the delegated scope and remaining budget before launch. Use ChatGPT-authenticated Codex, up to three concurrent writers, one isolated verifier, post-call metering and the existing reserve and integrity rules. Stop on a checked candidate, director stop, invalid direction, operator stop, insufficient reserve, unknown usage, overrun or integrity failure. No automatic retry, paid fallback or replacement. No publication. If the investigation yields only finite evidence, retain the previous result and do not expand the scan.

## Exact divisor identities

Can the director eliminate an entire ordered exponent pattern by combining an exact identity with divisibility by quantities that vary with the prime bases or exponent? Use the same exposed target and the same three patterns. A proof must cover every allowed prime tuple and every exponent of three from two onward. If a proposed obstruction applies only on a subfamily, identify the surviving range and check whether earlier bounds already exclude the examples. More finite coverage, fixed congruences and restatements of supplied statements do not count.

The offline gate authenticates the closed family study, excludes its sessions, and verifies the prior helper receipts against pinned digests. Each accepted statement has matching source bytes across isolated workers and a failed proof deletion for the same statement. Only the statements and source digests enter the evidence cards. Treat these results as prior exposure. The operator supplies no intervening mathematical hints. Keep the earlier studies and original thesis scores frozen.

Use `npm run director -- exact` with `status`, `rehearse`, `start <seal>`, `stop`, `audit` or `replay`. Rehearse without inference before opening the one-time ledger. The proposed ceiling is eight ChatGPT-only calls including direction, 520,000 reported tokens and two hours. Record a distinct ceiling within the delegated scope. At most two writers run in a wave with one isolated verifier. Two rounds of two writers leave one final director decision and one skeptical reviewer. The director can stop sooner. Aim for 7,000 characters per finding with a 12,000-character limit. The prior study recorded a rejected challenge without retaining a reason specific enough to determine whether length contributed. Keep proof fields empty and preserve the existing experiment limits.

Reserve before dispatch and allow final-wave overshoot under post-call metering. Stop on candidate, invalid direction, director or operator stop, insufficient reserve, unknown usage, overrun or integrity failure. No retries, substitution, paid fallback or publication. Independently review the strongest argument after closing the ledger. Separate formal proofs, informal deductions, failed claims and any offline follow-up from the autonomous result. If no new claim survives review, preserve the gap and pause this approach.

## Narrow region follow-up

This separate continuation asks whether the director can extend the previous reduction to the remaining narrow region of one ordered pattern. The exact mathematical brief stays private. Authenticate its digest, the previous manifest, closed ledger, replay and five independently checked helper statements. Exclude all earlier sessions. Give the statements to every participant. Withhold the old drafts, proof bodies and private reports. Do not reopen the original allowance.

Use `npm run director -- narrow` with `status`, `rehearse`, `start <seal>`, `stop`, `audit` or `replay`. The dashboard displays the same ledger. Rehearse after any runtime change. The ceiling is five ChatGPT-authenticated calls including direction, 325,000 reported tokens and 5,400 seconds. Reserve before dispatch and meter after each wave. A final wave may overshoot. Use two independent derivations followed by a director decision and at most one skeptical reviewer. Keep the existing verification reserve. Stop on a director stop, invalid direction, operator stop, inadequate reserve, unknown usage, overrun or integrity failure. No retries, substitutions, paid fallback or new numerical searches.

Count a uniform bound only when it covers the full stated region for every allowed exponent. Distinguish a constant bound from one that grows with the input. Check the recovery of ordered candidates, integrality and boundary cases. Record any surviving range. Written proposals count as informal evidence. Archive the live run before independently verifying the strongest proposal in isolated workers, including replay and deletion controls. Keep follow-up proofs separate from live credit.
