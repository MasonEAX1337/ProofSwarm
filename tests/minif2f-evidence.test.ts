import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  boundary,
  pathProbability,
  decide,
  results,
  type Row,
} from '../benchmarks/minif2f/evidence.ts'
import { cohort } from '../benchmarks/minif2f/contest.ts'
import { extract } from '../benchmarks/minif2f/panel.ts'

function rows(
  h: number,
  r: number,
  ties = 0,
  kind: 'rejected' | 'invalid' | 'expired' = 'rejected',
): Row[] {
  return Array.from({ length: h + r + ties }, (_, i) => ({
    target: String(i),
    stratum: i % 2 ? 'aime' : 'imo',
    probe: i >= h + r ? 'verified' : 'rejected',
    retry: i >= h + r ? null : i < h ? kind : 'verified',
    handoff: i >= h + r ? null : i < h ? 'verified' : kind,
  }))
}
test('cumulative error across both directions includes every early boundary exactly once', () => {
  assert.deepEqual(Object.keys(boundary).map(Number), [7, 10, 14, 17, 20, 23, 26])
  assert.equal(pathProbability(0.5, 7), 2 / 128)
  assert.equal(pathProbability(0.5, 10), (2 * 8 + 2 * 7) / 1024)
  assert(pathProbability(0.5) < 0.05)
  assert(pathProbability(0.8) > 0.8)
  assert(Math.abs(pathProbability(0.15) - pathProbability(0.85)) < 1e-12)
})
test('decisions use discordances, preserve both directions, and guard incomplete outcomes', () => {
  assert.equal(decide(rows(6, 0, 4), 78), null)
  assert.equal(decide(rows(7, 0, 4), 78), 'handoff')
  assert.equal(decide(rows(0, 7), 78), 'retry')
  assert.equal(decide(rows(7, 1), 78), null)
  assert.equal(decide(rows(9, 1), 78), 'handoff')
  assert.equal(decide(rows(7, 0, 0, 'expired'), 78), 'fragile')
  assert.equal(
    decide(
      rows(7, 0).map((x) => ({ ...x, stratum: 'imo' })),
      78,
    ),
    'fragile',
  )
  assert.equal(decide(rows(0, 0, 24), 78), 'low_yield')
  assert.equal(decide(rows(1, 1), 8), 'unreachable')
  assert.equal(decide(rows(7, 7), 78), 'unreachable')
  const s = results(rows(5, 1, 7))
  assert.deepEqual(
    [s.screened, s.triggered, s.handoffSolved, s.retrySolved, s.net],
    [13, 6, 12, 8, 4],
  )
})
test('the fresh pool excludes prior families, close templates and every Test statement', () => {
  const make = (id: string, expr: string) =>
    extract('theorem ' + id + ' : ' + expr + ' := by\n  sorry', 'Valid').rows[0]
  const old = make('amc12a_2008_p5', '3=3')
  const fresh = make('imo_1988_p1', '∀ x : ℕ, x + 3 > 0')
  const held = { ...make('aime_2018_p2', '2 ∣ 4'), split: 'Test' as const }
  assert.deepEqual(
    cohort([old, make('amc12b_2008_p5', 'True'), make('imo_1987_p1', '8=8'), fresh, held], [old]),
    [fresh],
  )
})
