import assert from 'node:assert/strict'
import { conditional, declaration, importLine, name, type Split, type Target } from './assembly.ts'
import { query, term } from './ladder-lean.ts'
import { specialist } from './late-handoff.ts'

export const construction = {
  key: 'graph-construction-01',
  limits: { calls: 3, tokens: 195000, seconds: 7200 },
  split: '6c2f9a15a47ea83e3c06e680defdbea698d0646b897feca13ac3ed64eebe7955',
  index: 1,
  // First acceptance, confirmation, isolated replay, blank proof, use and deletion.
  reserve: specialist.writerSeconds + 6 * 380 + 120,
} as const

export function constructionTask(t: Target, s: Split) {
  const parts = t.context.split('\nnoncomputable def h ')
  assert(parts.length === 2 && parts[0].includes('\ndef HasFarEdges '))
  return s.facts[construction.index] + '\n' + parts[0]
}

// Keep the upper bound a hypothesis. Check the compiled continuation refers to
// the proved constant after removing its binder, then remove that constant too.
export function constructionUse(t: Target, s: Split, proof: string) {
  const i = construction.index
  const binder = '(' + name(i) + ' : ' + s.facts[i] + ')'
  const original = conditional(t, s)
  assert(original.includes(binder))
  const cut = original.replace(binder, '')
  const combined = cut
    .replace(importLine(t), () => importLine(t) + declaration(t, name(i), s.facts[i], proof))
    .replace('#print axioms psConditional\n', '')
  return { use: term(t, combined, 1, i), deletion: query(t, cut, 'helper') }
}
