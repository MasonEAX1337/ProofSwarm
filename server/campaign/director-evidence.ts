import assert from 'node:assert/strict'
import { type Target, type Split, splitPlan } from './assembly.ts'
import { replacement } from './solo-first.ts'
import type { Job } from './director-schema.ts'
import type { Checked } from './ladder-lean.ts'

export type Card = {
  id: string
  mode: Job['mode']
  sources: string[]
  status:
    | 'rejected'
    | 'duplicate'
    | 'invalid'
    | 'conditional'
    | 'checked'
    | 'challenge'
    | 'experiment'
    | 'symbolic_checked'
    | 'symbolic_failed'
    | 'verified'
    | 'memory'
    | 'timeout'
  proof?: string
  feedback?: string
  finding?: string
  hints?: string[]
  facts?: string[]
  obligation?: string
  cost?: number
}

export function feedback(v: Checked) {
  const log = v.probe?.feedback || v.feedback || v.log
  const first = log.search(/^OMASubmission_\d+\.lean:\d+:\d+: error:/m)
  return log.slice(Math.max(0, first)).slice(0, 5800)
}

// A bounded arithmetic sanity check. Only parse literal products in the
// exact natural-number definition. Never execute generated expressions.
export function arithmetic(t: Target, body: string) {
  if (
    !t.context.includes(
      'def IsHyperperfect (k n : ℕ) : Prop :=\n  0 < k ∧ 1 < n ∧ n = 1 + k * ((∑ d ∈ n.properDivisors, d) - 1)',
    ) ||
    !t.goal.includes('HyperperfectNumber.IsHyperperfect 2 n')
  )
    return []
  const results = new Map<number, string>()
  const literals = body.replace(/HyperperfectNumber\.IsHyperperfect 2 (\d+)\s*:=/g, '⟨$1,')
  const terms = literals.matchAll(/(?:⟨|\()\s*(\d[\d\s*^]{0,90})(?:\)\.properDivisors|,)/gu)
  for (const [, term] of terms) {
    if (results.size >= 5) break
    if (!/^\d+(\s*\^\s*\d+)?(\s*\*\s*\d+(\s*\^\s*\d+)?)*$/.test(term.trim())) continue
    const n = term.split('*').reduce((acc, x) => {
      const [a, p = 1] = x.split('^').map(Number)
      return acc * a ** p
    }, 1)
    if (!Number.isSafeInteger(n) || n < 2 || n > 1e12 || results.has(n)) continue
    let sum = 1
    for (let i = 2; i * i <= n; i++) if (n % i === 0) sum += i + (i * i === n ? 0 : n / i)
    const rhs = 1 + 2 * (sum - 1)
    let family = ''
    if (n === rhs && t.goal.includes('(3 ^ (m + 1) - 2).Prime ∧ n = 3 ^ m * (3 ^ (m + 1) - 2)')) {
      for (let m = 1; 3 ** m <= n; m++) {
        const q = 3 ** (m + 1) - 2
        if (n !== 3 ** m * q) continue
        let prime = true
        for (let d = 2; d * d <= q; d++)
          if (q % d === 0) {
            prime = false
            break
          }
        if (prime) family = ' (inside family at m=' + m + ')'
      }
    }
    results.set(
      n,
      'n=' +
        n +
        ', proper divisor sum=' +
        sum +
        ', required RHS=' +
        rhs +
        (family || (n === rhs ? ' (equality only)' : ' (fails equality)')),
    )
  }
  return [...results.values()]
}
export function hints(t: Target, body: string, log: string, names: readonly string[]) {
  const out = arithmetic(t, body)
  for (const [, missing] of Array.from(
    log.matchAll(/Unknown (?:constant|identifier) `([\w.']+)`/g),
  ).slice(0, 4)) {
    const base = missing.replace(/\.(?:mp|mpr)$/, '')
    const found = replacement(base, names)
    if (found) out.push('Check spelling: ' + found + missing.slice(base.length))
  }
  return out
}
export function obligation(cards: Card[], id: string, t: Target) {
  const m = /^([aw]\d+)\.([12])$/.exec(id)
  assert(m)
  const parent = cards.find((c) => c.id === m[1] && c.status === 'conditional')!
  const index = Number(m[2]) - 1
  assert(parent?.proof && parent.facts?.[index])
  const split: Split | null = splitPlan(t, parent.proof, parent.facts)
  assert(split)
  return { split, index, parent }
}
