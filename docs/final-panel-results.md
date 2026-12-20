# ProofSwarm final evaluation

**All 15 problems now have results from all three methods.** The independent pair solved six, the persistent solo writer solved five and ProofSwarm solved three. Every ProofSwarm solve was also a solo solve. The pair's additional solve came on its seventh call on Erdős 1111. At a six-call cutoff, that lead disappears.

The decision is to keep solo as the reference strategy and keep feature development frozen. The cooperative policy cost more overall and produced no proof that depended on a specialist. The independent pair had the best observed solve count, but a one-problem margin on a purposively selected panel is weak evidence for changing the default.

## All 15 matched problems

| Strategy | Verified | Calls | Reported tokens | Tokens per solve | Elapsed | Tokens on unsolved problems |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Persistent solo | 5/15 | 58 | 1,519,218 | 303,844 | 2h 36m 59s | 1,134,786 |
| Independent pair | 6/15 | 74 | 1,737,371 | 289,562 | 2h 36m 58s | 917,584 |
| ProofSwarm | 3/15 | 66 | 1,744,910 | 581,637 | 3h 13m 59s | 1,593,968 |

All costs include unsuccessful assignments. Elapsed time includes verification through in-run replay and counts simultaneous work once. All methods had the same maximum per problem of 12 calls, 390,000 reported tokens and two hours. Equal ceilings allowed different realized spend. The pair paid for both responses in each wave, even if both solved the theorem.

On the three problems that solo and ProofSwarm both solved, time to first verification summed to 30m 20s for solo and 22m 54s for ProofSwarm. All three were in the [initial four-problem block](final-evaluation-results.md), where no specialist ran. This subset excludes every problem on which their outcomes differed.

The [original design](final-evaluation.md) was interrupted twice across three separately sealed runs. The full table is descriptive. It combines different writer deadlines and a change to memory-failure handling. Green 3 was exposed to an earlier partial independent wave. OEIS A247824 had a fresh solo session after a memory fault. Dropping both leaves independent at 6/13, solo at 5/13 and ProofSwarm at 3/13. The problems are pinned known development statements. This evaluation makes no novelty claim.

## The remaining 11

Each cell gives the outcome and number of charged calls. Only a verified original earns credit. The [target list](../server/campaign/final-evaluation.ts) identifies each exact variant.

| Problem | Rating | Solo | Independent | ProofSwarm |
| --- | ---: | --- | --- | --- |
| Green 3 | 43 | Stalled 6 | Repeated 4 | Stalled 6 |
| Two-hyperperfect characterization | 43 | Stalled 6 | Stalled 6 | Stalled 8 |
| Green 22 | 31 | Stalled 6 | Stalled 6 | Stalled 6 |
| Erdős 915 | 35 | Repeated 2 | Stalled 6 | Stalled 6 |
| OEIS A247824 | 42 | Reserve 5 | Stalled 6 | Reserve 5 |
| Erdős 1111 | 32 | Repeated 2 | **Verified 7** | Repeated 3 |
| MathOverflow 486451 | 43 | **Verified 3** | **Verified 6** | Stalled 6 |
| Erdős 405 | 43 | Stalled 6 | Repeated 4 | Stalled 6 |
| Erdős 395 | 31 | **Verified 1** | **Verified 4** | Specialist exhausted 3 |
| Six standard deviations | 43 | Repeated 2 | Repeated 5 | Repeated 3 |
| Erdős 46 | 31 | Stalled 6 | Repeated 4 | Stalled 6 |

Stalled means the continuation rule found insufficient progress. Repeated means a writer repeated a rejected submission or invalid format and the eligible writers retired. Reserve means there was insufficient capacity to fund another wave and its checks. These are operational outcomes. They do not establish that the problem is unsolvable.

### Cost and speed

| Strategy | Verified | Calls | Tokens | Tokens per solve | Elapsed | Writer time | Overlap | Lean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Solo | 2/11 | 45 | 1,126,135 | 563,068 | 1h 52m 19s | 1h 18m 49s | 0s | 33m 27s |
| Independent | 3/11 | 58 | 1,272,001 | 424,000 | 1h 46m 13s | 1h 44m 00s | 36m 22s | 38m 32s |
| ProofSwarm | 0/11 | 58 | 1,537,659 | Undefined | 2h 40m 11s | 1h 57m 20s | 7m 33s | 50m 20s |

| Strategy | Input | Cached within input | Output | Reasoning within output | Tokens on unsolved | Time on unsolved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Solo | 900,195 | 699,928 | 225,940 | 189,243 | 970,714 | 1h 29m 19s |
| Independent | 994,833 | 635,135 | 277,168 | 233,304 | 721,733 | 49m 57s |
| ProofSwarm | 1,216,114 | 915,448 | 321,545 | 270,242 | 1,537,659 | 2h 40m 11s |

The pair's extra solve used 212,709 tokens. On the two new problems both baselines solved, solo spent 155,421 tokens and reached first verification in a combined 20m 52s. The pair spent 337,559 tokens and took 30m 36s. There were no joint solves with ProofSwarm on these eleven.

### Where cooperation stopped

ProofSwarm made five planning attempts that produced checked reductions. One of three targeted handoff proposals also qualified. Thirteen specialist calls across six problems produced one twice-verified helper on the hyperperfect-number problem. The remaining dependencies never closed. There were zero automatic assemblies and zero final proofs with attributable cross-writer use.

Erdős 395 provides a useful comparison. Solo finished on its first call using 14,302 tokens. ProofSwarm made an opening attempt and two specialist calls, spent 71,683 tokens and stopped. On Erdős 1111 and MathOverflow 486451, ProofSwarm never dispatched a specialist. Thus the observations do not isolate the causal effect of delegation. More than one failure mode contributed to the gap.

### Paired analysis

| ProofSwarm versus solo | Solo verified | Solo unsolved |
| --- | ---: | ---: |
| ProofSwarm verified | 0 | 0 |
| ProofSwarm unsolved | 2 | 9 |

The paired difference was −18.2 percentage points. The two-sided exact McNemar p-value was 0.50. The prespecified conservative paired 95% interval spans −56.0 to +31.3 points under independent, identically distributed sampling. Selection and the protocol changes limit that interpretation. The data do not establish equivalence or general superiority.

- Excluding the previously attempted Green 3, independent solved 3/10, solo 2/10 and ProofSwarm 0/10. Excluding the interrupted OEIS assignment as well leaves the same numerators across nine families.
- Below rating 40, independent solved 2/5, solo 1/5 and ProofSwarm 0/5. At 40 and above, both baselines solved 1/6 and ProofSwarm 0/6.
- At six calls, independent and solo each solved two and ProofSwarm solved zero. At each family's smallest completed call count, solo retained two solves, ProofSwarm retained zero, and independent had zero in ten observable prefixes. Its first wave did not fit the one-call prefix on Erdős 395. These whole-wave truncations do not equalize tokens.

## Verification and interruptions

The [first continuation](final-completion.md) and [remaining balances](final-balance.md) used **161 calls and 3,935,795 reported tokens** over 6h 18m 44s of live time. All new calls settled and reconciled. The longest writer took 12m 39s. The longer writer deadline was tested offline, and no live writer needed the extra time. The adapter now waits for matching terminal and usage events and validates each cumulative meter again during ledger replay.

The first continuation stopped after 75 calls when a 4 GiB worker killed Lean during the solo attempt on OEIS A247824. That attempt had no mathematical verdict. We deducted the call, 44,346 tokens and 764 seconds from the fresh solo allowance. Its prior work stayed out of the prompt. The second continuation used 86 calls on the 20 remaining assignments. Eight further submissions reached the memory cap. Each had a matching checker rejection, Docker memory event and independent reproduction. None received proof credit.

The independent audit replayed 88 and 109 completed Lean queries from the two continuations in 2h 39m 13s outside the live clock. Seven successful scripts earned five assignment wins. Each passed the official statement and axiom checks, double acceptance, fresh replay and proof deletion. Across all three runs, 268 completed queries replayed with 542 distinct live and replay workers including diagnostic probes. All three ledger audits matched their archived reports.

The 45 scored assignments used 198 calls and 5,001,499 tokens. Including the earlier interrupted Green 3 wave, the full research cost was **200 calls, 5,013,453 known tokens plus one unknown charge**, and 8h 42m 57s of live time. The unknown charge cannot be recovered from the original log. Every allowance is closed. No new model run is scheduled.
