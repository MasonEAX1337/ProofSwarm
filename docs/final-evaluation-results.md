# Initial evaluation before the writer timeout

The [completed 15-problem comparison](final-panel-results.md) includes these four blocks and both subsequent runs. The original report below preserves the evidence at the first stop.

**The comparison stopped after four complete families out of 15.** All three strategies solved Erdős 602 (countable index), OEIS A217703 (conjecture 2) and Erdős 494 (products). All three stopped unsolved on the algebra problem concerning Equations 677 and 255. No specialist was dispatched. These observations leave the effect of cooperation unresolved.

The [frozen protocol](final-evaluation.md) and [implementation at b71a5b9](https://github.com/MasonEAX1337/ProofSwarm/commit/b71a5b982c736c7c3718486326d5b6fbf37445b9) defined 45 assignments. Twelve finished, one was interrupted and 32 were never offered. The panel covered pinned, known development statements. The study ran on 18–19 December 2026 UTC.

## Cost on the four complete families

| Strategy | Solved | Calls | Reported tokens | Tokens per solve | Wall time | Writer time | Writer overlap | Verification |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Persistent solo | 3/4 | 13 | 393,083 | 131,028 | 44m 40s | 30m 10s | 0s | 14m 29s |
| Independent pair | 3/4 | 16 | 465,370 | 155,123 | 50m 45s | 49m 56s | 20m 41s | 21m 30s |
| ProofSwarm | 3/4 | 8 | 207,251 | 69,084 | 33m 48s | 23m 56s | 0s | 9m 51s |

All four outcomes contribute to tokens per solve. Writer time sums all writers, including concurrent time. Wall time includes serial Lean checks, in-run replay and controls. Each strategy had the same per-family ceiling of 12 calls, 390,000 reported tokens and two hours. The independent strategy paid for both responses in a wave. Its two additional accepted scripts earned no extra credit.

| Strategy | Input | Cached within input | Output | Reasoning within output | Tokens on unsolved family | Time on unsolved family |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Persistent solo | 304,729 | 213,503 | 88,354 | 73,679 | 164,072 | 11m 07s |
| Independent pair | 317,706 | 151,099 | 147,664 | 124,456 | 195,851 | 12m 12s |
| ProofSwarm | 136,466 | 63,731 | 70,785 | 58,748 | 56,309 | 8m 10s |

ProofSwarm spent 47.3% fewer reported tokens and 24.3% less wall time than solo on these four families. Two observations explain why that difference deserves caution.

1. ProofSwarm stopped after repeating a rejected algebra script on call two. The other strategies each spent six calls on the problem. That one failure accounts for 107,763 of the 185,832 tokens separating ProofSwarm and solo.
2. Every ProofSwarm solution came from the initial writer. A proposed handoff on Erdős 494 failed qualification, then the same writer finished the proof. No planning split, specialist call, checked helper or cross-writer assembly occurred. On Erdős 602 an automatic name repair succeeded for the independent pair. ProofSwarm’s mechanical repair failed.

### Time to double acceptance

Each cell gives the calls charged for that assignment, followed by its elapsed time to the first double acceptance. Failed assignments show their final stop instead.

| Family | Persistent solo | Independent pair | ProofSwarm |
| --- | ---: | ---: | ---: |
| Erdős 602 | 1 · 4m 25s | 2 · 5m 55s | 2 · 5m 40s |
| OEIS A217703 | 2 · 11m 23s | 4 · 12m 58s | 2 · 10m 16s |
| Equations 677 and 255 | 6 · stalled | 6 · stalled | 2 · repeated script |
| Erdős 494 | 4 · 14m 32s | 4 · 10m 51s | 2 · 6m 58s |
| Sum of time on the three joint successes | 30m 20s | 29m 44s | 22m 54s |

The three joint successes used 229,011 tokens for solo, 269,519 for the independent pair and 150,942 for ProofSwarm. The observed differences include variation between individual generations and stopping points. They cannot establish a general speed or cost advantage.

## Paired outcomes and missing data

For each pair of strategies there were three joint successes, one joint failure, zero discordant completed families and 11 missing pairs. Two of seven families rated below 40 finished and both were solved by every strategy. Two of eight rated 40 or higher finished, with one success per strategy. The fifth family, Green 3, has no scored result. The final ten [families in the roster](../server/campaign/final-evaluation.ts) were entirely unoffered.

Assigning the missing families against and in favor of the team gives **−73.3 to +73.3 percentage points** for the possible full-panel difference in solve rate. These are bounds from missing data. The preregistered primary estimate, confidence interval and significance test are withheld. No relative performance claim is warranted.

No completed arm went beyond six calls, so truncation at six reproduces the observed scores. At the smallest achieved call count in each block, the results were as follows.

| Family | Call ceiling | Solo | Independent | ProofSwarm |
| --- | ---: | --- | --- | --- |
| Erdős 602 | 1 | Solved | No complete wave | Unsolved |
| OEIS A217703 | 2 | Solved | Unsolved | Solved |
| Equations 677 and 255 | 2 | Unsolved | Unsolved | Unsolved |
| Erdős 494 | 2 | Unsolved | Unsolved | Solved |

This sensitivity check preserves whole waves. It conditions on actual stopping times and gives a descriptive comparison only.

## Why the run stopped

The first Green 3 wave comprised calls 38 and 39 in the independent arm. One response reported 11,954 tokens. The other returned no valid meter after 900.712 seconds including initialization, consistent with the 900-second writer deadline. The ledger retained a metering fault. It cannot establish the underlying cause or recover the missing charge. The controller recorded both calls, withheld both responses from scoring and stopped before another reservation. No retry, replacement or further allowance was used.

The 37 calls on completed assignments used 1,065,704 tokens. Across all 39 calls, usage was **1,077,658 known tokens plus one unknown charge**. Known input was 768,244 including 428,333 cached. Known output was 309,414 including 259,315 reasoning. Total token spend and compliance with the token ceiling cannot be certified. Live elapsed time was 2h 24m 13s. Writer time was 1h 59m 59s with 21m 38s overlap. Verification took 45m 50s.

## Reproduction and decision

The ledger audit reproduced the stored report byte for byte. Independent replay reproduced all 71 recorded Lean queries in 36m 05s outside the live clock. The 72 original workers, 72 replay workers and 50 rehearsal workers were distinct. The extra worker in each measured set handled a diagnostic probe. Verification covered the exact originals, official receipts, axiom and statement checks and failed proof-deletion controls. The accounting gap remains open despite successful proof replay.

**Keep the persistent writer as the reference strategy.** The study established verified results on three known families, with no evidence of a cooperation advantage. The original allowance is closed. Any later comparison would need a separate decision about reliable accounting at writer deadlines. No new experiment is scheduled.
