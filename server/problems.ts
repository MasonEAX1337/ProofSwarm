import { replay } from './witness.ts'
import type { Problem } from '../shared.ts'

// Trusted declarations only. Network responses and model text never become Lean syntax.
export const suite: Problem[] = [
  {
    id: 'E399',
    name: 'Factorials and fourth powers',
    field: 'Number theory',
    source: 'Erdos399.erdos_399.variants.pollack_shapiro',
    scope: 'Finite case of the known Pollack–Shapiro result, with 0 ≤ n < 7 and 0 ≤ x < 7.',
    definitions: 'def fact : Nat → Nat\n  | 0 => 1\n  | n+1 => (n+1) * fact n',
    goal: ': ∀ n x : Fin 7, fact n.val + 1 ≠ x.val ^ 4',
  },
  {
    id: 'A119591',
    name: 'Prime witnesses',
    field: 'Number theory',
    source: 'OeisA119591.conjecture',
    scope: 'For n = 2, 3, 4, only. Bounded trial division certifies the witness k = 1.',
    definitions:
      'def primeTest (x : Nat) : Bool := x > 1 && (List.range x).all (fun d => d < 2 || x % d != 0)',
    goal: ': ∀ i : Fin 3, primeTest (2 * (i.val + 2) ^ 1 - 1) = true',
  },
  {
    id: 'E1136',
    name: 'Multiples of three',
    field: 'Number theory',
    source: 'Erdos1136.erdos_1136.variants.multiples_of_three',
    scope:
      'Local subgoal for the sum-of-two-powers problem. The sum of two multiples of three cannot equal a number with residue 1 or 2.',
    lemma: '(n m : Nat) : (3 * n + 3 * m) % 3 = 0',
    goal: '(n m x : Nat) (h : x % 3 = 1 ∨ x % 3 = 2) : 3 * n + 3 * m ≠ x',
  },
  {
    id: 'PS101',
    name: 'Twice a triangular sum',
    field: 'Induction',
    definitions: 'def tri : Nat → Nat\n  | 0 => 0\n  | n+1 => tri n + (n+1)',
    lemma: '(n : Nat) : 2 * tri n = n * (n+1)',
    goal: '(n : Nat) : 2 * tri n + n = n * (n+1) + n',
  },
  {
    id: 'PS102',
    name: 'Reverse over append',
    field: 'Lists',
    lemma: '(xs ys : List Nat) : (xs ++ ys).reverse = ys.reverse ++ xs.reverse',
    goal: '(xs ys : List Nat) : (xs ++ ys).reverse.reverse = xs ++ ys',
  },
  {
    id: 'PS103',
    name: 'Order under addition',
    field: 'Arithmetic',
    lemma: '(n m : Nat) : n ≤ n + m',
    goal: '(n m : Nat) (h : n < m) : 2 * n + 1 ≤ n + m',
  },
  {
    id: 'PS104',
    name: 'Doubling by recursion',
    field: 'Induction',
    definitions: 'def twice : Nat → Nat\n  | 0 => 0\n  | n+1 => twice n + 2',
    lemma: '(n : Nat) : twice n = n + n',
    goal: '(n m : Nat) : twice (n+m) = twice n + twice m',
  },
  {
    id: 'PS105',
    name: 'Product expansion',
    field: 'Algebra',
    lemma: '(n m : Nat) : n * (m + 1) = n * m + n',
    goal: '(n m : Nat) : (n + 1) * (m + 1) = n * m + n + m + 1',
  },
]

export const problems = [replay, ...suite]
