// Lean exports a small typed language, never executable input. Both evaluation
// and rendering use these same checked nodes. No search result is proof.
import assert from 'node:assert/strict'

export type Expr = string | number | [string, Expr] | [string, Expr, Expr]
export type Branch = {
  line: number
  vars: string[]
  premises: Expr[]
  goal: Expr
  omitted?: number
}
export type Witness = { branch: Branch; values: number[] }
export const bound = 64
export const maxNodes = 100000
const operators = {
  max: 'max',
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
    case 'max':
      return x > y ? x : y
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
  if (b.omitted !== undefined) assert(Number.isSafeInteger(b.omitted) && b.omitted >= 0)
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
      type: ['max', 'add', 'sub', 'mul', 'mod', 'div'].includes(op) ? 'nat' : 'prop',
      last: Math.max(l.last, r.last),
      eval: (a) =>
        op === 'and'
          ? l.eval(a) && r.eval(a)
          : op === 'or'
            ? l.eval(a) || r.eval(a)
            : binary(op, l.eval(a) as bigint, r.eval(a) as bigint),
      render: (a) =>
        op === 'max'
          ? '(max ' + l.render(a) + ' ' + r.render(a) + ')'
          : '(' +
            l.render(a) +
            ' ' +
            operators[op as keyof typeof operators] +
            ' ' +
            r.render(a) +
            ')',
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
  assert(!branch.omitted)
  return renderInstance({ branch, values }, bound)
}
export function adaptiveInstance(w: Witness) {
  return renderInstance(w, ceiling)
}
function renderInstance({ branch, values }: Witness, limit: number) {
  const { goal, premises } = compile(branch)
  assert(
    values.length === branch.vars.length &&
      values.every((n) => Number.isSafeInteger(n) && n >= 0 && n <= limit),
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

// Necessary inequalities over naturals. Ignore non-linear expressions here,
// but always check the full original tree before returning an assignment.
const ceiling = 100000
type Form = { coeff: bigint[]; constant: bigint }
function scale(a: Form, k: bigint): Form {
  return { coeff: a.coeff.map((c) => c * k), constant: a.constant * k }
}
function plus(a: Form, b: Form): Form {
  return { coeff: a.coeff.map((v, i) => v + b.coeff[i]), constant: a.constant + b.constant }
}
export function inequalities(b: Branch) {
  const out: Form[] = []
  function linear(e: Expr): Form | undefined {
    if (typeof e === 'number') return { coeff: b.vars.map(() => 0n), constant: BigInt(e) }
    if (typeof e === 'string')
      return { coeff: b.vars.map((s) => (s === e ? 1n : 0n)), constant: 0n }
    if (e[0] !== 'add' && e[0] !== 'mul') return
    const x = linear(e[1]),
      y = linear(e[2]!)
    if (!x || !y) return
    if (e[0] === 'add') return plus(x, y)
    if (x.coeff.every((c) => !c)) return scale(y, x.constant)
    if (y.coeff.every((c) => !c)) return scale(x, y.constant)
  }
  function collect(e: Expr, neg: boolean) {
    if (!Array.isArray(e)) return
    if (e[0] === 'not') return collect(e[1], !neg)
    if ((e[0] === 'and' && !neg) || (e[0] === 'or' && neg)) {
      collect(e[1], neg)
      collect(e[2]!, neg)
      return
    }
    const eq = (e[0] === 'eq' && !neg) || (e[0] === 'ne' && neg)
    if (!eq && e[0] !== 'le' && e[0] !== 'lt') return
    const l = linear(e[1]),
      r = linear(e[2]!)
    if (!l || !r) return
    const diff = plus(l, scale(r, -1n))
    if (eq) {
      out.push(diff, scale(diff, -1n))
      return
    }
    const f = neg ? scale(diff, -1n) : diff
    if ((e[0] === 'lt') !== neg) f.constant++
    out.push(f)
  }
  for (const p of b.premises) collect(p, false)
  collect(b.goal, true)
  return out
}
const floor = (a: bigint, b: bigint) => a / b - (a % b < 0n ? 1n : 0n)

// Intersect each variable's feasible interval with the bounds implied by
// the other variables. Negative coefficients use their largest feasible value.
function narrow(rows: Form[], lo: bigint[], hi: bigint[]) {
  for (let pass = 0; pass <= lo.length; pass++) {
    let changed = false
    for (const { coeff, constant } of rows) {
      const terms = coeff.map((c, i) => c * (c < 0n ? hi[i] : lo[i]))
      const min = terms.reduce((a, b) => a + b, constant)
      if (min > 0n) return false
      for (const [i, c] of coeff.entries()) {
        if (!c) continue
        const k = terms[i] - min
        if (c > 0n) {
          const upper = floor(k, c)
          if (upper < hi[i]) {
            hi[i] = upper
            changed = true
          }
        } else {
          const lower = -floor(k, -c)
          if (lower > lo[i]) {
            lo[i] = lower
            changed = true
          }
        }
        if (lo[i] > hi[i]) return false
      }
    }
    if (!changed) break
  }
  return true
}

// Skip composite runs in constant time, including when many prefixes fail.
let primeTable: Uint32Array | undefined
function nextPrime(n: number) {
  if (!primeTable) {
    const composite = new Uint8Array(ceiling + 1)
    for (let i = 2; i * i <= ceiling; i++)
      if (!composite[i]) for (let k = i * i; k <= ceiling; k += i) composite[k] = 1
    primeTable = new Uint32Array(ceiling + 2)
    let next = ceiling + 1
    for (let k = ceiling; k >= 0; k--) {
      if (k >= 2 && !composite[k]) next = k
      primeTable[k] = next
    }
  }
  return primeTable[n]
}
// Only positive conjuncts certify primality. A disjunction cannot justify
// skipping composite candidates or identifying a chain of primes.
export function primeVariables(b: Branch) {
  const indices = new Set<number>()
  function visit(e: Expr) {
    if (!Array.isArray(e)) return
    if (e[0] === 'prime' && typeof e[1] === 'string') indices.add(b.vars.indexOf(e[1]))
    if (e[0] === 'and') {
      visit(e[1])
      visit(e[2]!)
    }
  }
  b.premises.forEach(visit)
  return indices
}

export function adaptiveWitness(b: Branch, limit = maxNodes) {
  const { premises, goal } = compile(b)
  assert(Number.isSafeInteger(limit) && limit >= 1 && limit <= maxNodes)
  const rows = inequalities(b)
  const values: number[] = []
  const levels = Array.from({ length: b.vars.length + 1 }, (_, k) =>
    premises.filter((p) => p.last === k - 1),
  )
  const primes = primeVariables(b)
  // Evaluate a let-bound maximum after the arguments have been assigned.
  const definitions = b.vars.map((v, i) => {
    for (const e of b.premises) {
      if (!Array.isArray(e) || e[0] !== 'eq' || e[1] !== v) continue
      const rhs = e[2]!
      if (
        Array.isArray(rhs) &&
        rhs[0] === 'max' &&
        [rhs[1], rhs[2]].every(
          (x) => typeof x === 'number' || (typeof x === 'string' && b.vars.indexOf(x) < i),
        )
      )
        return () =>
          Math.max(
            ...[rhs[1], rhs[2]].map((x) =>
              typeof x === 'number' ? x : values[b.vars.indexOf(x as string)],
            ),
          )
    }
  })
  let nodes = 0
  function visit(k: number, lo: bigint[], hi: bigint[]): boolean {
    if (nodes === limit) throw RangeError('Search budget')
    nodes++
    if (levels[k].some((p) => !p.eval(values)) || (goal.last === k - 1 && goal.eval(values)))
      return false
    if (k === b.vars.length) return true
    if (!narrow(rows, lo, hi)) return false
    // An impossible later interval can otherwise exhaust the entire budget
    // enumerating unrelated earlier variables.
    for (const i of primes) if (i > k && nextPrime(Number(lo[i])) > hi[i]) return false
    const fixed = definitions[k]?.()
    if (fixed !== undefined) {
      if (fixed < lo[k] || fixed > hi[k]) return false
      lo[k] = hi[k] = BigInt(fixed)
    }
    for (let n = Number(lo[k]); n <= Number(hi[k]); n++) {
      if (primes.has(k)) {
        n = nextPrime(n)
        if (n > hi[k]) break
      }
      values[k] = n
      const left = lo.slice(),
        right = hi.slice()
      left[k] = right[k] = BigInt(n)
      if (visit(k + 1, left, right)) return true
    }
    return false
  }
  try {
    if (
      visit(
        0,
        b.vars.map(() => 0n),
        b.vars.map(() => BigInt(ceiling)),
      )
    )
      return { status: 'found', values, nodes } as const
    return { status: 'no_witness', nodes } as const
  } catch (e) {
    if (!(e instanceof RangeError)) throw e
    return { status: 'budget', nodes } as const
  }
}
