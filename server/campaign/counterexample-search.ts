// Lean exports a small typed language, never executable input. Both evaluation
// and rendering use these same checked nodes. No search result is proof.
import assert from 'node:assert/strict'

type Expr = string | number | [string, Expr] | [string, Expr, Expr]
export type Branch = { line: number; vars: string[]; premises: Expr[]; goal: Expr }
export type Witness = { branch: Branch; values: number[] }
export const bound = 64
export const maxNodes = 100000
const operators = {
  add: '+',
  sub: '-',
  mul: '*',
  div: '/',
  mod: '%',
  lt: '<',
  le: '≤',
  eq: '=',
  ne: '≠',
  and: '∧',
  or: '∨',
}
type Value = bigint | boolean
type Node = {
  type: 'nat' | 'prop'
  last: number
  eval: (a: number[]) => Value
  render: (a: (number | string)[]) => string
}
function prime(n: bigint) {
  if (n > 100000n) throw RangeError('Primality search bound')
  for (let k = 2n; k * k <= n; k++) if (n % k === 0n) return false
  return n >= 2n
}
function binary(op: string, x: bigint, y: bigint): Value {
  switch (op) {
    case 'add':
      return x + y
    case 'sub':
      return x > y ? x - y : 0n
    case 'mul':
      return x * y
    case 'div':
      return y === 0n ? 0n : x / y
    case 'mod':
      return y === 0n ? x : x % y
    case 'lt':
      return x < y
    case 'le':
      return x <= y
    case 'eq':
      return x === y
    case 'ne':
      return x !== y
    default:
      throw Error('Unknown arithmetic operation')
  }
}
function compile(b: Branch) {
  assert(Number.isSafeInteger(b.line) && b.line > 0)
  assert(Array.isArray(b.vars) && b.vars.length <= 6 && new Set(b.vars).size === b.vars.length)
  assert(
    b.vars.every(
      (s) =>
        typeof s === 'string' && /^[A-Za-z][\w']{0,31}$/.test(s) && s !== 'False' && s !== 'True',
    ),
  )
  assert(Array.isArray(b.premises) && b.premises.length <= 40)
  let size = 0
  function visit(e: Expr, depth = 0): Node {
    assert(++size <= 320 && depth < 32)
    if (typeof e === 'number') {
      assert(Number.isSafeInteger(e) && e >= 0 && e <= 100000)
      return { type: 'nat', last: -1, eval: () => BigInt(e), render: () => String(e) }
    }
    if (typeof e === 'string') {
      if (e === 'False' || e === 'True')
        return { type: 'prop', last: -1, eval: () => e === 'True', render: () => e }
      const i = b.vars.indexOf(e)
      assert(i >= 0)
      return { type: 'nat', last: i, eval: (a) => BigInt(a[i]), render: (a) => String(a[i]) }
    }
    assert(Array.isArray(e) && typeof e[0] === 'string')
    const op = e[0],
      l = visit(e[1], depth + 1)
    if (op === 'not' || op === 'prime') {
      assert(e.length === 2 && l.type === (op === 'prime' ? 'nat' : 'prop'))
      return {
        type: 'prop',
        last: l.last,
        eval: (a) => (op === 'prime' ? prime(l.eval(a) as bigint) : !l.eval(a)),
        render: (a) => '(' + (op === 'prime' ? 'Nat.Prime ' : '¬ ') + l.render(a) + ')',
      }
    }
    assert(e.length === 3 && Object.hasOwn(operators, op))
    const r = visit(e[2], depth + 1),
      logical = op === 'and' || op === 'or'
    assert(l.type === r.type && l.type === (logical ? 'prop' : 'nat'))
    return {
      type: ['add', 'sub', 'mul', 'mod', 'div'].includes(op) ? 'nat' : 'prop',
      last: Math.max(l.last, r.last),
      eval: (a) =>
        op === 'and'
          ? l.eval(a) && r.eval(a)
          : op === 'or'
            ? l.eval(a) || r.eval(a)
            : binary(op, l.eval(a) as bigint, r.eval(a) as bigint),
      render: (a) =>
        '(' + l.render(a) + ' ' + operators[op as keyof typeof operators] + ' ' + r.render(a) + ')',
    }
  }
  const goal = visit(b.goal),
    premises = b.premises.map((e) => visit(e))
  assert(goal.type === 'prop' && premises.every((p) => p.type === 'prop'))
  return { goal, premises }
}
export function validateBranch(b: Branch) {
  compile(b)
}
export function claim(b: Branch) {
  return compile(b).goal.render(b.vars)
}
export function instance({ branch, values }: Witness) {
  const { goal, premises } = compile(branch)
  assert(
    values.length === branch.vars.length &&
      values.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= bound),
  )
  assert(premises.every((p) => p.eval(values)) && !goal.eval(values))
  return (
    '(' +
    [...premises.map((p) => p.render(values)), '(¬ ' + goal.render(values) + ')'].join(' ∧ ') +
    ')'
  )
}
export function findWitness(b: Branch, limit = maxNodes) {
  const { goal, premises } = compile(b)
  assert(Number.isSafeInteger(limit) && limit >= 1 && limit <= maxNodes)
  const values: number[] = []
  const levels = Array.from({ length: b.vars.length + 1 }, (_, k) =>
    premises.filter((p) => p.last === k - 1),
  )
  let nodes = 0
  function visit(k: number): boolean {
    if (nodes === limit) throw RangeError('Search budget')
    nodes++
    if (levels[k].some((p) => !p.eval(values)) || (goal.last === k - 1 && goal.eval(values)))
      return false
    if (k === b.vars.length) return true
    for (let n = 0; n <= bound; n++) {
      values[k] = n
      if (visit(k + 1)) return true
    }
    return false
  }
  try {
    if (visit(0)) return { status: 'found', values, nodes } as const
    return { status: 'no_witness', nodes } as const
  } catch (e) {
    if (!(e instanceof RangeError)) throw e
    return { status: 'budget', nodes } as const
  }
}
