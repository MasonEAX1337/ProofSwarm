import { gap, specialist } from './late-handoff.ts'
import { reserveSeconds } from './erdos358.ts'
import type { Split, Target } from './assembly.ts'
import type { Checked } from './ladder-lean.ts'
import type { Limits } from '../forecast/policy.ts'

export const selection = {
  key: 'selection-01',
  limits: { calls: 8, tokens: 520000, seconds: 10800 },
  direct: 5,
  specialists: 3,
} as const

export const specialistReserve = reserveSeconds('helper', 1) + specialist.writerSeconds - 900
export function enoughForGap(left: Limits) {
  return left.calls >= 1 && left.tokens >= 65000 && left.seconds >= 4 * 380 + specialistReserve
}

// Conservatively skip variants retaining the whole mathematical predicate.
// Ignore quantifiers, container types, binder names and namespace qualification.
// This syntactic filter cannot decide mathematical equivalence.
function symbols(s: string) {
  // Ignore additive shifts and scaling when richer operators or named
  // functions identify the predicate. A bound variable can have any length.
  const terms = s.match(/[\p{L}_][\p{L}\p{M}\d_'.]*|[∣^%*+\/∑∏]/gu) ?? []
  const core = new Set<string>()
  for (const term of terms) {
    const n = term.split('.').at(-1)!
    if (!term.includes('.') && !/^(?:[A-Z][a-zA-Z]+|[∣^%∑∏])$/.test(n)) continue
    if (n && !/^(Nat|Int|Real|Finset|Set|Infinite|Finite|Fin|True|False)$/.test(n)) core.add(n)
  }
  return core.size ? core : new Set(terms.filter((n) => /^[*+\/]$/.test(n)))
}
type Choice =
  | { reason: 'localized'; split: Split }
  | { reason: 'unlocalized' | 'same_predicate' | 'trivial' | 'wrapper'; split?: undefined }
export function selectGap(t: Target, code: string, v: Checked): Choice {
  const split = gap(t, code, v)
  if (!split) return { reason: 'unlocalized' }
  const statement = split.facts[0]
  const parent = symbols(t.goal),
    sub = symbols(statement)
  if (!sub.size || /\b(False|True)\b/.test(statement)) return { reason: 'trivial' }
  if (!parent.size || [...parent].every((s) => sub.has(s))) return { reason: 'same_predicate' }
  const retained = split.proof.split('\n').filter((l) => !/^\s*(classical|intro\b.*)?$/.test(l))
  if (retained.length < 2) return { reason: 'wrapper' }
  return { reason: 'localized', split }
}
