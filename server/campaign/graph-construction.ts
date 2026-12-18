import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import {
  conditional,
  helper,
  declaration,
  importLine,
  name,
  type Split,
  type Target,
} from './assembly.ts'
import { query, term, type Query, type Checked } from './ladder-lean.ts'
import { specialist } from './late-handoff.ts'

export const construction = {
  key: 'graph-construction-01',
  limits: { calls: 3, tokens: 195000, seconds: 7200 },
  split: '6c2f9a15a47ea83e3c06e680defdbea698d0646b897feca13ac3ed64eebe7955',
  index: 1,
  // First acceptance, confirmation, isolated replay, blank proof, use and deletion.
  reserve: specialist.writerSeconds + 6 * 380 + 120,
} as const

export const upperBound = { key: 'upper-bound-01', limits: construction.limits } as const
export type SavedConstruction = { ledger: string; replay: string; source: string; proof: string }

export function constructionTask(t: Target, s: Split, index: 0 | 1) {
  const parts = t.context.split('\nnoncomputable def h ')
  assert(parts.length === 2 && parts[0].includes('\ndef HasFarEdges '))
  return s.facts[index] + '\n' + parts[0]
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

// Replay the saved lemma in isolation. Check the continuation with the
// construction installed and the upper bound as its sole remaining premise.
export async function qualifyUpperBound(
  t: Target,
  s: Split,
  saved: SavedConstruction,
  check: (q: Query, fresh: true) => Promise<Checked>,
) {
  const code = helper(t, s, 1, saved.proof)
  assert.equal(sha(code), saved.source)
  const previous = await check(query(t, code, 'helper'), true)
  if (!previous.ok || previous.source !== saved.source) return false
  const blank = await check(query(t, helper(t, s, 0, 'skip'), 'helper'), true)
  if (blank.ok || !blank.log.includes('unsolved goals')) return false
  const partial = constructionUse(t, s, saved.proof)
  const dep = await check(partial.use, true)
  if (!dep.ok || !dep.used) return false
  const drop = await check(partial.deletion, true)
  if (drop.ok || !drop.log.includes('Unknown identifier `psFact2`')) return false
  const without = partial.deletion.code
    .replace('(' + name(0) + ' : ' + s.facts[0] + ')', '')
    .replace(importLine(t), () => importLine(t) + declaration(t, name(1), s.facts[1], saved.proof))
  const missing = await check(query(t, without, 'helper'), true)
  return !missing.ok && missing.log.includes('Unknown identifier `psFact1`')
}
