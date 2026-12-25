import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { digest, certificate, id } from './certificate.mjs'
import { bands, check, limit, survivors } from './math.mjs'
export { certificate }
const file = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')
const hash = (name) => createHash('sha256').update(file(name)).digest('hex')
const methods = ['swarm', 'solo', 'independent']
export function audit() {
  assert.equal(
    hash('panel.csv'),
    'd514e3670adc35fa525e756da99043eee17d4c884e000b5691e4bac389031b2b',
  )
  const [head, ...lines] = file('panel.csv').trim().split('\n')
  // The public export contains only plain fields without commas or quoting.
  const keys = head.split(',')
  const rows = lines.map((line) => {
    const values = line.split(',')
    assert.equal(values.length, keys.length)
    return Object.fromEntries(
      keys.map((k, i) => [k, /^\d+$/.test(values[i]) ? Number(values[i]) : values[i]]),
    )
  })
  const problems = Object.values(Object.groupBy(rows, (r) => r.id))
  assert.equal(problems.length, 6)
  const wins = [],
    orders = new Set()
  for (const group of problems) {
    assert.deepEqual(
      group.map((r) => r.order),
      [1, 2, 3],
    )
    assert.deepEqual(group.map((r) => r.method).sort(), [...methods].sort())
    orders.add(group.map((r) => r.method).join())
    for (const r of group) {
      assert(['verified', 'reserve'].includes(r.result))
      assert.equal(r.result === 'verified', /^[0-9a-f]{64}$/.test(r.source_sha256))
      assert.equal(r.input, r.cached_input + r.uncached_input)
      assert.equal(r.total_tokens, r.input + r.output)
      assert.equal(r.excluding_cached_input, r.uncached_input + r.output)
      assert(
        r.output >= r.reasoning_in_output &&
          r.total_tokens <= 1e6 &&
          r.calls <= 40 &&
          r.elapsed_ms <= 21600000,
      )
    }
    if (new Set(group.map((r) => r.result)).size > 1)
      wins.push(...group.filter((r) => r.result === 'verified').map((r) => r.source_sha256))
  }
  assert.equal(orders.size, 6)
  assert.deepEqual(wins, [digest])
  assert.equal(rows.find((r) => r.source_sha256 === digest).id, id)
  assert.equal(rows.filter((r) => r.cooperative === 'True').length, 3)
  return methods.map((method) => {
    const selected = rows.filter((r) => r.method === method)
    const sum = (k) => selected.reduce((s, r) => s + r[k], 0)
    return {
      method,
      solved: selected.filter((r) => r.result === 'verified').length,
      ...Object.fromEntries(keys.slice(6, -1).map((k) => [k, sum(k)])),
    }
  })
}

// Independent direct search for proper divisors. No Lean masks or cached witnesses.
export function enumerate() {
  const small = Array.from({ length: 103 }, (_, i) => i + 3).filter((n) =>
    check(n).every((x) => !x.factor),
  )
  assert.deepEqual(small, survivors)
  const primes = [3, 5, 11, 13, 19, 29, 37]
  const threshold = (p) => 2 ** (p - 1) + p
  for (const p of primes) {
    const residues = new Set(Array.from({ length: p - 1 }, (_, i) => 2 ** (i + 1) % p))
    for (let j = 1; j < p; j++) assert(residues.has(j))
  }
  let count = 0
  for (const [i, [d, lo, hi]] of bands.entries()) {
    // Above 105, n must be odd since n-2 is prime. Every p in
    // this prefix must divide n, by full residue coverage and n > threshold(p).
    const low = i === 0 ? 106 : threshold(primes[i + 1]) + 1
    const high = i === bands.length - 1 ? limit : threshold(primes[i + 2])
    assert(low > threshold(primes[i + 1]))
    assert.equal(
      d,
      primes.slice(0, i + 2).reduce((a, b) => a * b),
    )
    assert.deepEqual([lo, hi], [Math.ceil(low / d), Math.floor(high / d)])
    for (let t = lo + (lo % 2 === 0 ? 1 : 0); t <= hi; t += 2) {
      const n = d * t
      let found = false
      for (let k = 1; k < 44 && !found; k++) {
        const diff = n - 2 ** k
        for (let p = 3; p < 200 && p < diff; p += 2)
          if (diff % p === 0) {
            found = true
            break
          }
      }
      assert(found, 'Missing witness for ' + n)
      count++
    }
  }
  return count
}
if (import.meta.main) {
  assert.equal(
    hash('Erdos1142.lean'),
    '4f2f5196d70305a7362363528ea59a41708f7b589a3f59efc06d36428b006071',
  )
  certificate()
  console.log('Original SHA-256', digest)
  console.table(audit())
  console.log('Odd multipliers eliminated:', enumerate(), 'Survivors:', survivors.join(', '))
}
