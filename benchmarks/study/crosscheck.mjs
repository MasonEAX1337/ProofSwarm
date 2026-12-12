// Direct enumeration is deliberately separate from estimate.mjs's convolution.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

export function crosscheck({ runs, analysis, matchedAnalysis }, manifest) {
  const panel = manifest.targets.filter((t) => t.stage === 'study')
  const cells = Object.values(Object.groupBy(panel, (t) => t.cell))
  assert.equal(cells.length, 4)
  assert.ok(cells.every((cell) => cell.length === 3))
  assert.equal(new Set(panel.map((t) => t.id)).size, 12)
  assert.equal(runs.length, 72)
  for (const [flag, result] of [
    ['verified', analysis],
    ['matched', matchedAnalysis],
  ]) {
    const differences = {}
    let wins = 0,
      losses = 0,
      ties = 0,
      blocks = 0,
      retained = 0
    const totals = { adaptive: 0, independent: 0, single: 0 }
    const faults = []
    for (const { id } of panel) {
      differences[id] = 0
      for (const repetition of [1, 2]) {
        const triple = runs.filter((x) => x.target === id && x.repetition === repetition)
        assert.equal(triple.length, 3)
        const outcomes = new Map()
        for (const row of triple) {
          assert.ok(Object.hasOwn(totals, row.policy) && !outcomes.has(row.policy))
          assert.equal(typeof row[flag], 'boolean')
          assert.equal(typeof row.fault, 'boolean')
          if (row.fault) faults.push(JSON.stringify([id, repetition, row.policy]))
          totals[row.policy] += Number(row[flag])
          outcomes.set(row.policy, Number(row[flag]))
        }
        const d = outcomes.get('adaptive') - outcomes.get('independent')
        if (d > 0) wins++
        else if (d < 0) losses++
        else ties++
        differences[id] += d / 2
        if (!triple.some((x) => x.fault)) {
          retained += d
          blocks++
        }
      }
    }
    assert.deepEqual(differences, result.differences)
    assert.deepEqual(faults.sort(), [...result.faults].sort())
    assert.deepEqual([wins, losses, ties], [result.wins, result.losses, result.ties])
    for (const [policy, n] of Object.entries(totals)) assert.equal(n / 24, result.rates[policy])
    const gain = (wins - losses) / 24
    assert.equal(gain, result.adaptiveMinusIndependent)
    assert.equal(totals.adaptive / 24 - totals.single / 24, result.adaptiveMinusSingle)
    assert.equal(totals.independent / 24 - totals.single / 24, result.independentMinusSingle)
    assert.deepEqual(result.withoutFaultyBlocks, {
      blocks,
      excluded: 24 - blocks,
      adaptiveMinusIndependent: blocks ? retained / blocks : null,
    })
    // Each integer encodes one ordered resample in base three.
    const data = new Float64Array(3 ** 12)
    for (let i = 0; i < data.length; i++) {
      let digits = i,
        sum = 0
      for (const group of cells) {
        for (let draw = 0; draw < 3; draw++) {
          sum += differences[group[digits % 3].id]
          digits = Math.floor(digits / 3)
        }
      }
      data[i] = sum / 12
    }
    data.sort()
    const quantile = (p) => data[Math.ceil(data.length * p) - 1]
    assert.equal(data.length, result.bootstrapResamples)
    assert.deepEqual([quantile(0.025), quantile(0.975)], result.interval95)
    assert.equal(gain >= 0.1 && quantile(0.025) > 0, result.passesNumericalThreshold)
  }
}

if (import.meta.main) {
  const { review } = await import('./report.mjs')
  const read = (f) => readFileSync(new URL('../../.data/v0.4/' + f, import.meta.url), 'utf8')
  const report = review('study', read('study.jsonl'))
  assert.equal(read('study.report.json'), JSON.stringify(report, null, 2) + '\n')
  crosscheck(report, JSON.parse(read('manifest.json')))
  console.log('Both paired analyses agree with direct enumeration of 531,441 resamples each.')
}
