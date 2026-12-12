// Supplemental summaries for fully audited stages. Never feed these data back to a writer.
import assert from 'node:assert/strict'

type Slot = {
  index: number
  history: number[]
  log?: string
  sourceHash?: string
  result: 'malformed' | 'accepted' | 'rejected' | 'fault' | 'unspent'
  tokens?: number
}

export function category({ result, log = '' }: Pick<Slot, 'log' | 'result'>) {
  if (result === 'fault')
    return log === 'Unexpected model event or tool invocation' ? 'discardedEvent' : 'checkerFault'
  if (result === 'accepted') return 'accepted'
  if (result === 'malformed') {
    if (log.startsWith('Only plain Lean tactics')) return 'plainTacticFilter'
    if (log.startsWith('Omit the leading by')) return 'leadingBy'
    if (log.startsWith('Return a nonempty tactic')) return 'emptyOrOversize'
    return 'invalidResponse'
  }
  const reason = log.split('\n', 1)[0]
  if (/forbidden axioms:.*\bsorryAx\b/.test(reason)) return 'unfinishedDependency'
  if (/forbidden axioms:/.test(reason)) return 'otherAxiom'
  // Ignore warnings and secondary errors. A heartbeat limit is a Lean rejection.
  const first = log.match(/: error: ([^\n]*)/)?.[1] ?? ''
  if (/deterministic.*timeout|maximum number of heartbeats/i.test(first)) return 'heartbeats'
  if (/^unknown (identifier|constant|namespace|tactic)/i.test(first)) return 'unknownName'
  if (/^unsolved goals/i.test(first)) return 'unsolvedGoals'
  if (/type mismatch/i.test(first)) return 'typeMismatch'
  if (/made no progress/i.test(first)) return 'noProgress'
  return 'otherRejection'
}

function group() {
  return {
    calls: 0,
    tokens: 0 as number | null,
    knownTokens: 0,
    missingUsage: 0,
    reachedLean: 0,
    withHistory: 0,
    repeats: { inHistory: 0, sameWave: 0, hiddenEarlier: 0 },
    reasons: {} as Record<string, { calls: number; tokens: number | null }>,
  }
}

// Counts only. The caller first reconciles the complete report with the source journal.
export function summarize(raw: string) {
  const totals = group()
  const byPolicy = new Map<string, ReturnType<typeof group>>()
  let policy: string | undefined
  const seen = new Map<string, { index: number; wave: number }[]>()
  for (const line of raw.trimEnd().split('\n')) {
    const e = JSON.parse(line)
    if (e.type === 'run') {
      policy = e.row.policy
      assert.ok(policy && ['single', 'independent', 'adaptive'].includes(policy))
      if (!byPolicy.has(policy)) byPolicy.set(policy, group())
      seen.clear()
    }
    if (e.type !== 'slot') continue
    assert.ok(policy)
    const a: Slot = e.slot
    if (a.result === 'unspent') continue
    assert.ok(['accepted', 'rejected', 'malformed', 'fault'].includes(a.result))
    const reason = category(a)
    const prior = a.sourceHash ? (seen.get(a.sourceHash) ?? []) : []
    for (const g of [totals, byPolicy.get(policy)!]) {
      g.calls++
      if (a.tokens === undefined) {
        assert.equal(reason, 'discardedEvent')
        g.missingUsage++
        g.tokens = null
      } else {
        g.knownTokens += a.tokens
        if (g.tokens !== null) g.tokens += a.tokens
      }
      g.reachedLean += Number(a.result !== 'malformed' && reason !== 'discardedEvent')
      g.withHistory += Number(a.history.length > 0)
      const bin = (g.reasons[reason] ??= { calls: 0, tokens: 0 })
      bin.calls++
      bin.tokens = a.tokens === undefined || bin.tokens === null ? null : bin.tokens + a.tokens
      if (prior.some((p) => a.history.includes(p.index))) g.repeats.inHistory++
      else if (prior.some((p) => p.wave === e.wave)) g.repeats.sameWave++
      else if (prior.length) g.repeats.hiddenEarlier++
    }
    if (a.sourceHash) seen.set(a.sourceHash, [...prior, { index: a.index, wave: e.wave }])
  }
  return { totals, byPolicy: Object.fromEntries(byPolicy) }
}
