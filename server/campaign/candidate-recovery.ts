// Recover a numerical lead. Only the isolated official checker can credit a proof.
import assert from 'node:assert/strict'
import { z } from 'zod'
import { shape } from './structure.ts'

const decimal = z
  .string()
  .max(40)
  .regex(/^[1-9][0-9]*$/)
const input = z.strictObject({
  status: z.literal('unverified'),
  request: shape,
  steps: z.int().positive(),
  n: z
    .string()
    .max(256)
    .regex(/^[1-9][0-9]*$/),
  factors: z
    .array(z.tuple([decimal, z.int().min(1).max(32)]))
    .min(1)
    .max(8),
})
const node = z.strictObject({
  p: decimal,
  a: decimal,
  factors: z.array(decimal).min(1).max(64),
})
export type Certificate = z.infer<typeof node>
export type Propose = (bases: string[]) => unknown

function smallPrime(p: bigint) {
  if (p < 2n || p >= 1000n) return false
  for (let i = 2n; i * i <= p; i++) if (p % i === 0n) return false
  return true
}

// The proposal is untrusted. Check a bottom-up Lucas proof before generating
// any Lean, including dependencies shared by different prime bases.
export function checkTree(bases: bigint[], raw: unknown) {
  const tree = z.array(node).max(80).parse(raw)
  const proven = new Set<bigint>()
  const known = (p: bigint) => proven.has(p) || smallPrime(p)
  for (const c of tree) {
    const p = BigInt(c.p),
      a = BigInt(c.a),
      factors = c.factors.map(BigInt)
    assert(p >= 1000n && !proven.has(p) && a > 1n && a < p)
    assert(factors.every(known))
    assert.equal(
      factors.reduce((s, x) => s * x, 1n),
      p - 1n,
    )
    const power = (e: bigint): bigint => {
      if (e === 0n) return 1n
      const x = power(e / 2n)
      return (x * x * (e % 2n ? a : 1n)) % p
    }
    assert.equal(power(p - 1n), 1n)
    for (const q of new Set(factors)) assert.notEqual(power((p - 1n) / q), 1n)
    proven.add(p)
  }
  assert(bases.every(known))
  const needed = new Set(bases)
  for (const c of [...tree].reverse()) {
    assert(needed.has(BigInt(c.p)))
    for (const q of c.factors) needed.add(BigInt(q))
  }
  return tree
}

export function recoverCandidate(raw: unknown, propose: Propose) {
  const invalid = { status: 'invalid' as const }
  const parsed = input.safeParse(raw)
  if (!parsed.success) return invalid
  const { request, steps, n, factors } = parsed.data
  const a = factors[0][0] === '3' ? factors[0][1] : 0
  const rest = factors.slice(a ? 1 : 0)
  if (
    steps > request.steps ||
    a < request.three[0] ||
    a > request.three[1] ||
    rest.length !== request.powers.length ||
    rest.some(
      ([p, e], i) => e !== request.powers[i] || BigInt(p) <= BigInt(rest[i - 1]?.[0] ?? '3'),
    )
  )
    return invalid
  const bases = factors.map(([p]) => BigInt(p))
  if (bases.some((p) => p < 1000n && !smallPrime(p))) return invalid
  let product = 1n,
    sigma = 1n
  for (const [p, e] of factors) {
    const x = BigInt(p)
    product *= x ** BigInt(e)
    sigma *= (x ** BigInt(e + 1) - 1n) / (x - 1n)
  }
  if (String(product) !== n || 2n * sigma !== 3n * product + 1n) return invalid
  if (factors.reduce((s, [, e]) => s * (e + 1), 1) > 65536)
    return { status: 'divisor_limit' as const }
  const large = bases.filter((p) => p >= 1000n).map(String)
  const proposal = large.length ? propose(large) : []
  if (proposal === null) return { status: 'uncertified' as const }
  const tree = checkTree(bases, proposal)
  // Independent of the search recurrence. Count each divisor exactly once.
  const ds = [1n]
  for (const [p, e] of factors) {
    const length = ds.length
    let power = 1n
    for (let i = 1; i <= e; i++) {
      power *= BigInt(p)
      for (let j = 0; j < length; j++) ds.push(ds[j] * power)
    }
  }
  assert.equal(new Set(ds).size, ds.length)
  assert(ds.every((d) => product % d === 0n))
  const sum = ds.reduce((v, d) => v + (d === product ? 0n : d), 0n)
  assert.equal(sum, sigma - product)
  assert.equal(2n * sum - 1n, product)
  const family =
    a > 0 &&
    rest.length === 1 &&
    rest[0][1] === 1 &&
    BigInt(rest[0][0]) === 3n ** BigInt(a + 1) - 2n
  const status = family ? 'family' : rest.length >= 2 ? 'ready' : 'unsupported'
  return { status, n, factors, tree, properSum: String(sum), divisors: ds.length } as const
}
