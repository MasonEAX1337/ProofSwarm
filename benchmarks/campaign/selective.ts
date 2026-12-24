import assert from 'node:assert/strict'
import { assignments, compare, rotation, type Score } from './tool-panel.ts'
export const selectiveStudy = 'selective-01'
export const selectiveNames = [
  ['Erdos413.erdos_413.variants.bigOmega_largest_barrier_lt_100k', 'Erdos413', ['IsBarrier'], 31],
  ['Erdos418.erdos_418.variants.soln', 'Erdos418', [], 32],
  [
    'Erdos675.erdos_675.variants.squarefree',
    'Erdos675',
    ['IsTranslation', 'HasTranslationProperty'],
    32,
  ],
] as const
export const selectiveOrder = rotation(selectiveNames, 'selective', selectiveStudy)
export function selectiveAssignments(
  targets: Parameters<typeof assignments>[0],
  scope: Record<string, unknown>,
  excluded: string[],
  count: number,
) {
  assert(count === 2 || count === 3)
  return assignments(targets, scope, excluded, count, selectiveOrder)
}
export const selectiveComparison = (rows: Score[]) => compare(rows, selectiveOrder, 'selective')

export function mayExpand(events: unknown[]) {
  return events.some(
    (p) => typeof p === 'object' && p !== null && 'launch' in p && p.launch === true,
  )
}
