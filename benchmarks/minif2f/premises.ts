import assert from 'node:assert/strict'
import {
  rank,
  signatures,
  fetchTypes,
  shortlist,
  type Entry,
} from '../../server/workspace/references.ts'
export * from '../../server/workspace/references.ts'
import type { Parent } from './targeted-panel.ts'
import { submissionText } from './submissions.ts'

export type Repair = Parent & { name: string; suggestions: Entry[] }

export function repairText(c: Repair, arm: 'retrieval' | 'whole') {
  const text = submissionText(
    c.task,
    {
      proof: c.proof,
      note: '',
      usage: null,
      generationMs: 0,
      checkMs: 0,
      checks: [
        { ok: false, log: c.log, target: c.task.statementHash, panel: '', source: c.source },
      ],
    },
    true,
  )
  if (arm === 'whole' || !c.suggestions.length) return text
  return [
    text,
    'Lean failed to resolve ' +
      c.name +
      ' in this proof. Avoid repeating that reference or guessing replacements.',
    'These exact theorem names and types were checked in the pinned import Mathlib environment. Check the hypotheses, namespaces and conclusion before applying one. The list is incomplete and may be irrelevant. You may derive the step directly or change the proof.',
    ...c.suggestions.map((x) => x.signature),
  ].join('\n')
}
export const controls = [
  ['Nat.add_com', 'Nat.add_comm'],
  ['Finset.sum_rang_succ', 'Finset.sum_range_succ'],
  ['Real.log_mulll', 'Real.log_mul'],
  ['List.lenght_append', 'List.length_append'],
  ['Nat.coprime_commm', 'Nat.coprime_comm'],
  ['Set.union_com', 'Set.union_comm'],
]
export async function testCatalog(names: string[]) {
  assert(names.length > 200000)
  const order = rank(
    names,
    controls.map(([name]) => ({ name, statement: '' })),
  )
  const tests = [...new Set(order.flat())]
  const result = await fetchTypes(tests)
  const types = signatures(tests, result)
  const ranks = order.map(
    (a, i) => shortlist(a, types).findIndex((x) => x.name === controls[i][1]) + 1,
  )
  assert(ranks.every(Boolean))
  return { count: names.length, ranks }
}
