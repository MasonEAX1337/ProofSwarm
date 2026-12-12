import { readFileSync } from 'node:fs'
import type { Problem } from '../shared.ts'

export const replay: Problem = {
  id: 'A119591.H1',
  name: 'Prime witnesses for 2 through 19',
  field: 'Number theory',
  source: 'OeisA119591.conjecture',
  scope:
    'Replay of solved step R1.H1. Find k > 0 for each n from 2 through 19. PrimeNat uses the elementary divisor definition. This is a local formalization, separate from the official Mathlib checker.',
  goal: ': ∀ n : Nat, 2 ≤ n → n ≤ 19 → ∃ k : Nat, 0 < k ∧ PrimeNat (2 * n ^ k - 1)',
  definitions: readFileSync(new URL('../lean/Prime.lean', import.meta.url), 'utf8'),
}

export const witnessMenu = [1, 2, 3, 4].map((k) => 'Search exponents 1 through ' + k)
// JS proposes a short certificate. Lean checks every divisor, range split and bound.
export function certificate(choice: string, mathlib = false) {
  const limit = witnessMenu.indexOf(choice) + 1
  if (!limit) throw Error('Invalid witness search action')
  const proof = ['intro n lo hi']
  for (let n = 2; n <= 19; n++) {
    for (let k = 1; k <= limit; k++) {
      const p = 2 * n ** k - 1
      let d = 2
      while (d * d <= p && p % d !== 0) d++
      if (d * d <= p) continue
      proof.push(
        'by_cases h : n = ' + n,
        '· subst n',
        '  exact ⟨' +
          k +
          ', by decide, ' +
          (mathlib ? 'by norm_num' : 'trial ' + d + ' (by decide) (by decide) (by decide)') +
          '⟩',
      )
      break
    }
  }
  proof.push('omega')
  return proof.join('\n  ')
}
