// Pure analysis on already adjudicated study outcomes. No data fetch or execution.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const manifest = JSON.parse(
  readFileSync(new URL('../../.data/v0.4/manifest.json', import.meta.url)),
)
const panel = manifest.targets.filter((t) => t.stage === 'study')
const policies = ['adaptive', 'independent', 'single']
const key = (r) => JSON.stringify([r.target, r.repetition, r.policy])

export function estimate(outcomes) {
  // Each matched policy run contributes one outcome after receipt review.
  // Interruption without an accepted goal counts as zero and remains visible.
  const expected = new Set(
    panel.flatMap((t) =>
      [1, 2].flatMap((repetition) =>
        policies.map((policy) => key({ target: t.id, repetition, policy })),
      ),
    ),
  )
  const table = new Map()
  const faults = []
  for (const row of outcomes) {
    assert.ok(expected.delete(key(row)), 'Unexpected, duplicate, or non-study row')
    assert.equal(typeof row.verified, 'boolean')
    assert.equal(typeof row.fault, 'boolean')
    if (row.fault) faults.push(key(row))
    table.set(key(row), Number(row.verified))
  }
  assert.equal(expected.size, 0, 'The study is incomplete')
  const rates = Object.fromEntries(
    policies.map((p) => [
      p,
      outcomes.filter((r) => r.policy === p && r.verified).length / (2 * panel.length),
    ]),
  )
  const cells = new Map()
  let wins = 0,
    losses = 0
  const differences = {}
  for (const t of panel) {
    const delta = [1, 2].map((repetition) => {
      const y = (policy) => table.get(key({ target: t.id, repetition, policy }))
      return y('adaptive') - y('independent')
    })
    wins += delta.filter((d) => d === 1).length
    losses += delta.filter((d) => d === -1).length
    const total = delta[0] + delta[1]
    differences[t.id] = total / 2
    if (!cells.has(t.cell)) cells.set(t.cell, [])
    cells.get(t.cell).push(total)
  }
  // Exact stratified bootstrap distribution on integer sums. Resample entire
  // targets with both repetitions, three draws per cell, never attempts.
  let mass = new Map([[0, 1]])
  for (const members of cells.values()) {
    assert.equal(members.length, 3)
    for (let draw = 0; draw < members.length; draw++) {
      const next = new Map()
      for (const [sum, n] of mass)
        for (const d of members) next.set(sum + d, (next.get(sum + d) || 0) + n)
      mass = next
    }
  }
  const all = [...mass].sort(([a], [b]) => a - b)
  const weight = all.reduce((n, [, v]) => n + v, 0)
  const quantile = (q) => {
    let accumulated = 0
    for (const [value, n] of all) {
      accumulated += n
      if (accumulated >= q * weight) return value / (panel.length * 2)
    }
  }
  return {
    rates,
    adaptiveMinusIndependent: (wins - losses) / (panel.length * 2),
    interval95: [quantile(0.025), quantile(0.975)],
    wins,
    losses,
    ties: 2 * panel.length - wins - losses,
    differences,
    faults,
    bootstrapResamples: weight,
  }
}
