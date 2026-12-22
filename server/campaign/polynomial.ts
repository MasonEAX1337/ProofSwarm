// Small exact bivariate polynomials. Bounds apply at every intermediate
// operation, including substitution and pseudo-division. No eval or CAS.
import assert from 'node:assert/strict'

const stride = 32
export type Poly = ReadonlyMap<number, bigint>
const xDegree = (k: number) => k % stride
const yDegree = (k: number) => Math.floor(k / stride)
const degree = (k: number) => xDegree(k) + yDegree(k)
function term(k: number, c: bigint) {
  assert(degree(k) <= 12 && c >= -(10n ** 15n) && c <= 10n ** 15n, 'polynomial limit')
  return c
}
export const X: Poly = new Map([[1, 1n]]),
  Y: Poly = new Map([[stride, 1n]])
export const constant = (n: number | bigint): Poly =>
  n ? new Map([[0, term(0, BigInt(n))]]) : new Map()
export function add(a: Poly, b: Poly): Poly {
  const r = new Map(a)
  for (const [k, c] of b) {
    const v = term(k, (r.get(k) ?? 0n) + c)
    if (v) r.set(k, v)
    else r.delete(k)
  }
  return r
}
export function mul(a: Poly, b: Poly): Poly {
  let r: Poly = new Map()
  for (const [i, c] of a) {
    const row = new Map<number, bigint>()
    for (const [j, d] of b) row.set(i + j, term(i + j, c * d))
    r = add(r, row)
  }
  return r
}
export const neg = (a: Poly) => mul(constant(-1), a)
export const sub = (a: Poly, b: Poly) => add(a, neg(b))
export function power(a: Poly, n: number) {
  let result = constant(1)
  for (let i = 0; i < n; i++) result = mul(result, a)
  return result
}
export const positive = (p: Poly) => p.size > 0 && [...p.values()].every((c) => c > 0n)
export function divideX(a: Poly): Poly {
  const r = new Map<number, bigint>()
  for (const [i, c] of a) {
    assert(xDegree(i) > 0)
    r.set(i - 1, c)
  }
  return r
}
export function shift(p: Poly, m: number, x: number, y: number) {
  const scale = constant(m)
  const xs = add(mul(scale, X), constant(x)),
    ys = add(mul(scale, Y), constant(y))
  let r = constant(0)
  for (const [i, c] of p)
    r = add(r, mul(constant(c), mul(power(xs, xDegree(i)), power(ys, yDegree(i)))))
  const modulus = BigInt(m)
  const residue = Number((((r.get(0) ?? 0n) % modulus) + modulus) % modulus)
  const quotient = new Map<number, bigint>()
  for (const [k, c] of sub(r, constant(residue))) {
    assert(c % modulus === 0n)
    quotient.set(k, c / modulus)
  }
  return { residue, quotient }
}

export function parse(text: string): Poly {
  assert(text.length <= 180 && /^[0-9xy +*^()-]+$/.test(text))
  const tokens = text.match(/[0-9]+|[^ ]/g) ?? []
  assert(tokens.length <= 96)
  let i = 0
  function atom(): Poly {
    const token = tokens[i++]
    if (token === 'x') return X
    if (token === 'y') return Y
    if (token === '(') {
      const a = sum()
      assert(tokens[i++] === ')')
      return a
    }
    assert(/^(0|[1-9][0-9]{0,4})$/.test(token))
    return constant(Number(token))
  }
  function factor() {
    const minus = tokens[i] === '-'
    if (minus) i++
    let a = atom()
    if (tokens[i] === '^') {
      i++
      const e = tokens[i++]
      assert(/^[1-6]$/.test(e))
      a = power(a, Number(e))
    }
    return minus ? neg(a) : a
  }
  function product() {
    let a = factor()
    while (tokens[i] === '*') {
      i++
      a = mul(a, factor())
    }
    return a
  }
  function sum() {
    let a = product()
    while (tokens[i] === '+' || tokens[i] === '-') {
      const op = tokens[i++]
      a = op === '+' ? add(a, product()) : sub(a, product())
    }
    return a
  }
  const a = sum()
  assert(i === tokens.length)
  return a
}

// The only route from untrusted expression strings to Lean is this
// printer. Names are compiler-owned and a minus never becomes a comment.
export function render(p: Poly, names: ['x', 'y'] | ['k', 'l'] = ['x', 'y']) {
  const variable = (name: string, n: number) => (n === 0 ? '' : n === 1 ? name : name + '^' + n)
  const terms = [...p].sort(([a], [b]) => degree(b) - degree(a) || xDegree(b) - xDegree(a))
  return (
    terms
      .map(([i, c], j) => {
        const abs = c < 0n ? -c : c
        return (
          (c < 0n ? (j ? ' - ' : '-') : j ? ' + ' : '') +
          [
            abs !== 1n || i === 0 ? String(abs) : '',
            variable(names[0], xDegree(i)),
            variable(names[1], yDegree(i)),
          ]
            .filter(Boolean)
            .join('*')
        )
      })
      .join('') || '0'
  )
}

// Maintain scale*M = quotient*D + remainder, cancelling one y term
// at a time without fractions or assuming an invertible leading term.
export function eliminate(M: Poly, D: Poly) {
  const linear = new Map<number, bigint>()
  for (const [i, c] of D) {
    assert(yDegree(i) <= 1)
    if (yDegree(i)) linear.set(i - stride, c)
  }
  assert(linear.size && M.size)
  let remainder = M,
    quotient = constant(0),
    scale = constant(1)
  for (let j = Math.max(...[...M.keys()].map(yDegree)); j > 0; j--) {
    const top = new Map<number, bigint>()
    for (const [i, c] of remainder) if (yDegree(i) === j) top.set(i - stride, c)
    if (!top.size) continue
    remainder = sub(mul(linear, remainder), mul(top, D))
    quotient = add(mul(linear, quotient), top)
    scale = mul(linear, scale)
  }
  assert(quotient.size && remainder.size, 'degenerate reduction')
  if (positive(neg(remainder))) {
    remainder = neg(remainder)
    scale = neg(scale)
    quotient = neg(quotient)
  }
  assert(!sub(mul(M, scale), add(mul(D, quotient), remainder)).size)
  return { remainder, scale, quotient }
}
