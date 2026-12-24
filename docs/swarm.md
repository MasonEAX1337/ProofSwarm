# ProofSwarm v3 · Four persistent peers

Can four researchers sharing mathematical work solve a hard theorem that a persistent solo researcher and four independent researchers miss under the same total budget?

## How the writers cooperate

[The system prompts and notebook](../server/campaign/swarm.ts) give each researcher a starting perspective. One looks for structure, one designs computational tests, one tries alternative formulations and one works backwards from Lean. Any writer can change strategy, write code, propose a split, prove an open fact, critique a claim, repair a draft or finish the original. Nobody assigns jobs. There is no AI supervisor or separate planning call.

The runner installs base and developer instructions once when starting each ephemeral Codex thread. The manifest stores the instructions, and reservations bind each lane to its prompt digest. The opening perspectives and the submission interface are identical across both four-writer groups. Only the swarm gets instructions to collaborate and a shared notebook. The solo writer can use all four approaches.

Each round starts from a snapshot. Every call settles before the runner checks submissions in dispatch order. The next turn includes the exact target, budget, new findings, numerical observations, diagnostics and an index of conditional facts. The writer gets its own full archived feedback. Peer diagnostics are excerpted. A writer can request the archived source and feedback with `read`. This costs a turn. The writer can report which cards it used on any submission. A note can include a question or a proposed division of work. Sessions retain their own history between rounds. Independent writers share the aggregate resource limits but cannot see one another's work. No session or notebook crosses assignments.

A malformed response or rejected draft costs a call and generates feedback. A voluntary stop retires only that writer. The runner never retires someone for a poor draft or requires permission to pivot. A Lean-checked reduction opens one or two facts that any writer with access can tackle. Only the swarm can complete another writer's split. The runner assembles a full proof once all its facts pass.

## Frozen pilot

[The schedule](../benchmarks/campaign/swarm.ts) uses two known theorems with separate families. The history check covers aliases and imports. Writers receive definitions and the exact goal. Reference solutions stay outside the experiment. Prior training exposure is unknown. Catalogue scores are selection signals. Actual difficulty for these agents is an outcome.

| Target | Score | Order |
| --- | ---: | --- |
| Impossibility of a Hamiltonian arc decomposition of the directed cube at m = 2 | 43 | Swarm, solo, independent |
| Erdős 470 variant, at least six distinct prime divisors of an odd weird number | 37 | Independent, solo, swarm |

Each method has **2,000,000 reported tokens in total**, divided evenly between the problems. Each assignment has up to 40 calls and six elapsed hours. No transfers, new attempts or replacement targets. Six serial assignments allow at most 240 calls, six million tokens and 36 aggregate hours. Run up to four model calls simultaneously within an assignment. Use ChatGPT-authenticated gpt-6-astra at extra-high effort, identical isolated Python workers, Lean 4.33.1, the same reference-name index, one verifier queue and the same [verification controls](tool-match.md). No paid fallback.

Before each round, reserve for each active lane the larger of 65,000 tokens and its last charge plus any positive growth from the preceding charge plus 40,000. Round up the mean reservation and multiply by the width. Preserve time for serialized checks and final replay. If necessary narrow the round, giving skipped lanes priority next time. Metering happens after the round. A final round can overshoot. Stop the assignment on a verified original, exhaustion of all willing writers or insufficient reserve. Stop the study on unknown usage, overrun, drift, integrity failure, unexplained verifier failure or an operator stop. Preserve all charges and outstanding reservations.

## Evidence and interpretation

Count only a complete proof of the pinned original, checked twice and independently replayed in a fresh worker from archived bytes. Deleting the proof must fail. Require confirmed helpers, compiled dependencies, individual deletion controls and distinct contributing sessions to credit a cooperative proof. Report citations, shared tests, failed drafts and useful transfers separately. Replay numerical data and empty results in fresh sandboxes. Numbers alone never establish a theorem.

Compare all six assignments, including failures, by solved count, calls, total tokens, cached input, reasoning, elapsed time, Lean time and Python use. Reasoning is included in output. Count every dispatched turn including simultaneous calls after a winning submission. Compare speed and compute on shared successes. Report partial results and costs if interrupted. Do not score missing outcomes. Two cases can demonstrate feasibility or expose a failure mode. They cannot establish a population advantage or isolate the effect of prompt wording.

## Running and auditing

Use `npm run swarm -- status` first. The delegated operator rehearses with `npm run swarm -- rehearse 2` on a clean pinned checkout. The rehearsal uses two identity checks, two blank proofs, two simple automation controls and a Python smoke test. It makes zero model calls. Use `npm run swarm -- start 2 <digest>` once with the matching seal. Use `npm run swarm -- stop` to drain the active round and `npm run swarm -- audit` to reconstruct a completed study. The runner lock and original ledger govern all work. Keep the private manifest, submissions, receipts and results under `.data/campaigns/swarm-v3-01/`.

Run `node --test tests/swarm.test.ts tests/turn-meter.test.ts` offline for persistence, visibility, dependency, system prompt, accounting and reconstruction tests.

## Sandbox interruption review

If a program exceeds its output limit, Docker can start removing its container before the runner issues a forced removal. On that specific conflict the runner checks the daemon inventory for the disposable worker. Only confirmed removal permits a limit receipt. An unavailable daemon or a worker still present after the bounded checks remains a fatal error. Never use truncated output as evidence.

For a fully metered interruption immediately after recording a program start, `npm run swarm -- audit` reconstructs the exact ledger up to the missing receipt and reports `missing_program_receipt`. This does not recover the original program output, continue the assignment or award a score. The original manifest and journals remain unchanged. Any fixes apply to future studies.
