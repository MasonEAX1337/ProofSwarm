import assert from 'node:assert/strict'
import { z } from 'zod'
import { sha } from '../../verifier/official/pins.ts'
import { declaration, importLine, safe, type Target } from './assembly.ts'
import { query } from './ladder-lean.ts'
import type { Check } from './director-verify.ts'
import {
  parse,
  render,
  eliminate,
  positive,
  constant,
  divideX,
  neg,
  mul,
  sub,
  shift,
} from './polynomial.ts'

const request = z.strictObject({
  numerator: z.string().max(180),
  denominator: z.string().max(180),
  residues: z.tuple([z.int().min(2).max(24), z.int().positive(), z.int().positive()]).optional(),
})
export function requestFrom(text: string) {
  if (!text.startsWith('derive ')) return null
  const line = text.split('\n', 1)[0]
  if (line.length > 700) return null
  try {
    return request.parse(JSON.parse(line.slice(7)))
  } catch {
    return null
  }
}
export type Derivation = {
  kind: 'divisibility' | 'bound'
  remainder: string
  minimum?: number
  conclusion: string
  fact: string
  proof: string
}
export function derive(raw: unknown): Derivation {
  const input = request.parse(raw)
  const M = parse(input.numerator),
    D = parse(input.denominator)
  const { remainder: F, scale, quotient } = eliminate(M, D)
  const remainder = render(F)
  const equation = '(' + render(M) + ') = (' + render(D) + ')*q'
  const common = [
    'let d := ' + render(D),
    'let f := ' + remainder,
    'let u := (' + render(scale) + ')*q - (' + render(quotient) + ')',
    'have hu : f = d*u := by',
    '  dsimp [u,d,f]',
    '  linear_combination (' + render(scale) + ') * hq',
  ]
  if (!input.residues) {
    const conclusion = '(' + render(D) + ') ∣ (' + remainder + ')'
    return {
      kind: 'divisibility',
      remainder,
      conclusion,
      fact: '∀ x y q : ℤ, ' + equation + ' → ' + conclusion,
      proof: ['intro x y q hq', ...common, 'exact ⟨u, hu⟩'].join('\n'),
    }
  }
  // If D = 1+xL and F = D+xH then H = D*(H-L*(u-1)).
  // Positivity forces the integer quotient to be nonnegative.
  const [m, x, y] = input.residues
  assert(x < m && y < m && positive(D) && positive(F))
  const L = divideX(sub(D, constant(1)))
  const H = divideX(sub(F, D))
  const d = shift(D, m, x, y),
    h = shift(H, m, x, y)
  assert(d.residue === 1 && h.residue > 0, 'no supported nontrivial residue bound')
  const minimum = h.residue
  const delta = sub(H, mul(constant(minimum), D))
  const left = neg(new Map([...delta].filter(([, v]) => v < 0n)))
  const right = new Map([...delta].filter(([, v]) => v > 0n))
  assert(left.size, 'tautological bound')
  const conclusion = render(left) + ' ≤ ' + render(right)
  const fact =
    '∀ k l q x y : ℤ, 0 ≤ k → 0 ≤ l → x = ' +
    m +
    '*k + ' +
    x +
    ' → y = ' +
    m +
    '*l + ' +
    y +
    ' → ' +
    equation +
    ' → ' +
    conclusion
  const dd = render(d.quotient, ['k', 'l']),
    hh = render(h.quotient, ['k', 'l'])
  const proof = [
    'intro k l q x y hk hl hx hy hq',
    ...common,
    'let g := ' + render(H),
    'have hfg : f = d+x*g := by dsimp [d,g,f]; ring',
    'have hcg : x*g = d*(u-1) := by linear_combination hu - hfg',
    'let t := g - (' + render(L) + ')*(u-1)',
    'have ht : g = d*t := by',
    '  dsimp [t,d]',
    '  dsimp [d] at hcg',
    '  linear_combination -(' + render(L) + ') * hcg',
    'have hx1 : 1 ≤ x := by omega',
    'have hy1 : 1 ≤ y := by omega',
    'have hdpos : 0 < d := by dsimp [d]; positivity',
    'have hfpos : 0 < f := by dsimp [f]; positivity',
    'have hf : f = d*(1+x*t) := by rw [hfg,ht]; ring',
    'have ht0 : 0 ≤ t := by',
    '  by_contra h',
    '  have h1 : t ≤ -1 := by omega',
    '  have h2 : 1+x*t ≤ 0 := by nlinarith [mul_le_mul_of_nonneg_left h1 (show 0 ≤ x by omega)]',
    '  linarith [mul_nonpos_of_nonneg_of_nonpos hdpos.le h2]',
    'have hdmod : d = ' + m + '*(' + dd + ')+1 := by dsimp [d]; rw [hx,hy]; ring',
    'have hgmod : g = ' + m + '*(' + hh + ')+' + minimum + ' := by dsimp [g]; rw [hx,hy]; ring',
    'have hmod : t = ' + m + '*((' + hh + ')-(' + dd + ')*t)+' + minimum + ' := by',
    '  rw [hdmod] at ht',
    '  linear_combination hgmod - ht',
    'have hmin : ' + minimum + ' ≤ t := by omega',
    'have he : d*' + minimum + ' ≤ g := by rw [ht]; exact mul_le_mul_of_nonneg_left hmin hdpos.le',
    'dsimp [d,g] at he',
    'linear_combination he',
  ].join('\n')
  assert(fact.length <= 1800 && proof.length <= 9000)
  return { kind: 'bound', remainder, minimum, conclusion, fact, proof }
}

export async function certify(t: Target, r: Derivation, check: Check) {
  const build = (body: string) =>
    query(
      t,
      importLine(t) + declaration(t, 'psFact1', safe(t, r.fact), body) + '#print axioms psFact1\n',
      'helper',
    )
  const positive = build(r.proof),
    blank = build('skip')
  const workers = new Set<string>()
  for (const [q, fresh] of [
    [positive, false],
    [positive, true],
    [blank, true],
  ] as const) {
    const v = await check(q, fresh)
    assert(
      v.source === sha(q.code) && v.worker && !workers.has(v.worker),
      'invalid symbolic verification receipt',
    )
    workers.add(v.worker)
    assert(
      !v.memory &&
        !/maximum number of heartbeats|timeout|maximum recursion depth|out of memory/i.test(v.log),
      'symbolic verification resource limit',
    )
    if (!fresh && !v.ok) return { status: 'rejected' as const, diagnostic: v.log.slice(0, 500) }
    if (q === positive) assert(v.ok, 'symbolic replay failed')
    else assert(!v.ok && v.log.includes('unsolved goals'), 'missing deletion control')
  }
  return { status: 'verified' as const, source: sha(positive.code), fact: r.fact }
}

export function symbolicGuide(left: number, branches = false, families = false) {
  return (
    (families
      ? 'Use symbolic tests only when relevant to the unbounded claim. '
      : branches
        ? 'Choose the most useful experiment independently. Prefer one writer per round so later decisions can use the observations. Seek a candidate, a rigorous structural exclusion, or a full numerical resolution of previously unfinished cases. A larger partial window alone does not count. Use symbolic derivation only if its hypotheses apply and it can change the next decision. '
        : 'In this pilot prefer one writer per round. Ask for an algebraic restriction on an unresolved branch, then use or challenge it in another round. ') +
    'The controller can derive and Lean-check a conditional integer restriction. ' +
    left +
    ' requests remain. A challenge writer may use the first line of finding: derive {"numerator":"y^2+x","denominator":"2*y+x"}. Use your own equation for the branch, never the example. This requests elimination of y from numerator=denominator*q (integer x,y,q, denominator linear in y). Use explicit * and + - ^ with small natural exponents and parentheses, only x,y as variables. For a positive denominator 1+x*L and positive remainder you can also request a bound via "residues":[m,a,b] meaning x=m*k+a and y=m*l+b with nonnegative integer k,l, 1<=a,b<m<=24. Unsupported forms are declined. Supply no Lean or proposed conclusion. On the next line state how the assumptions arise. Match every hypothesis before using a result. Only the exact proposition of a symbolic_checked card is established, never its relevance to the original.\n'
  )
}
