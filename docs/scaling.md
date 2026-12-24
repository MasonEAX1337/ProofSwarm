# Three budgets on the same three difficult theorems

Can more sustained search produce a fully replayable proof after a smaller allowance would have stopped the same search? This pilot tests the existing [sustained search policy](capability.md). Keep the model, extra-high reasoning setting, proof format, feedback, verifier, stagnation rules and software revision fixed across all nine runs. A budget sets an upper bound on calls and time, with reported tokens metered after each request.

Apply the [autonomous research policy](../AGENTS.md#autonomous-research-authority) when selecting a live study. Keep all session and batch limits below.

## Design

Use the audited A6 case from the single-run plan plus both advanced B5 development cases in the same pinned panel that had four checked rejections. Recompute the Phase 5, 15 and 16 histories, exclude the recovered B6 and its near duplicates, require distinct families, and block any B5 that entered the later retrieval or type-fit comparisons. The selector was designed with knowledge of prior outcomes. These are historically exposed problems and three observations per profile are exploratory.

Each row has a dedicated sequence of independent sessions. The three rows start together. A row can move to its next session as soon as its previous session ends. Rotate the order so that every profile occupies each position once.

| Development case | First session | Second session | Third session |
| --- | --- | --- | --- |
| A6 | Standard | Extended | Small |
| Earlier B5 | Extended | Small | Standard |
| Later B5 | Small | Standard | Extended |

| Profile | Runs | Tokens per run | Calls per run | Time per run |
| --- | ---: | ---: | ---: | ---: |
| Small | 3 | 500,000 | 12 | 3 hours |
| Standard | 3 | 1,000,000 | 24 | 6 hours |
| Extended | 3 | 3,000,000 | 60 | 12 hours |

Each row has at most 21 hours of individual search allowances. The outer batch limit is 36 hours, 288 calls and 13.5 million reported tokens. Unused allowances cannot move between runs. The single campaign and the batch share an exclusion check. Launching one prevents spending a second allowance on the same proposal.

Start each session with a new ephemeral writer and a separate ledger history. No earlier script, solution or diagnostics from another session enter its prompts. A verified result stops that session. Complete the other independent sessions even if another budget has solved the same target. Never replace a target. Freeze the policy until the whole comparison is closed.

Only one isolated Lean worker may run at once. Checks, diagnostic probes, signature lookups and second verifications wait in the same queue. Each call reserves 65,000 reported tokens and 3,600 seconds, including queue time. Each request has a 900-second timeout. Use ChatGPT authentication only. Stop on the [existing progress rules](capability.md#search-policy), including a check every 100,000 reported tokens. Missing metering, overrun, identity drift, verifier failures or inconsistent replay halt new work across the batch. Settle work already in flight. Up to three calls can be outstanding at a stop, so reported usage can exceed the allowance. Preserve unresolved reservations after interruption. No paid fallback or automatic renewal.

## Run and inspect

Use the original private checkout and the pinned local toolchain. Rehearsal checks all three statement headers, deletion controls and simple automation baselines. It creates a local manifest and makes zero model calls. The tests include simulated concurrent writers and fail-stop scenarios.

```sh
node --test tests/scaling.test.ts tests/capability.test.ts
npm run scaling -- status
npm run scaling -- rehearse
# Check the nine-run manifest, remaining budget and post-call metering risk
npm run scaling -- start "$MANIFEST" --live --accept-reported-metering
npm run scaling -- audit
# Run independently with no writer credentials
npm run scaling -- replay
```

Local records stay in `.data/campaigns/scaling-01`. The audit reconstructs the plan, reservations, settlements, decisions and queued checks, then checks the archived files against the ledger and receipt. Give mathematical credit only after independent replay of the exact file, a failing deletion control, and acceptance of the same proof in the pinned upstream declaration. A completed batch can contain zero successes. Treat infrastructure failures and incomplete runs separately.

## Decision after the pilot

Report outcomes paired by theorem alongside calls, reported and cached tokens, reasoning tokens, output tokens, elapsed time and stop reasons. Reasoning tokens are already included in output. For each valid trace, `pastSmall` and `pastStandard` indicate whether the lower allowance would have excluded some work, including the reserve required before dispatch. These flags describe the trace. They cannot predict what another writer would have done.

- If no higher-budget run needs additional capacity, investigate the stop reasons or choose harder problems before raising ceilings.
- If additional capacity yields a replayed proof where a matched lower tier stopped, preserve the successful path and propose replication on independent families.
- If additional capacity repeatedly leads to the same failure, improve the mathematical strategy or feedback before spending more.
- If metering or replay fails, resolve the failure before interpreting the comparison.

Three families can expose a bottleneck or a promising path. They cannot establish a scaling law, a causal advantage for a budget or a benefit from cooperation. This pilot isolates independent search. A later collaboration test needs its own bounded protocol within the delegated objective.
