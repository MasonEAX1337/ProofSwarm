// A fact is closed over the entire problem. Never infer arguments by rewriting
// the writer's proof or splice a hypothesis into the final target.
import assert from 'node:assert/strict'
import { proofBody } from '../proofs.ts'
import { hash } from './manifest.ts'

export type Target = {
  id: string
  module: string
  decl: string
  goal: string
  context: string
  family: string
  difficulty: number
}
export type Split = { target: string; proof: string; facts: string[] }
const words = (s: string) => s.split(/[^\p{L}\p{M}\p{N}_'!?]+/u)
const flat = (s: string) => s.replace(/[\s()]/gu, '')
export const name = (i: number) => 'psFact' + (i + 1)
export const importLine = (t: Target) => 'import ' + t.module + '\n\n'
export const originalType = (t: Target) => 'type_of% @' + t.decl
export function safe(t: Target, raw: string) {
  const body = proofBody(raw, 'research')
  assert(
    !words(body).some((x) =>
      [
        'OMA',
        'solution',
        'psConditional',
        'psIdentity',
        'type_of',
        'sorryAx',
        t.decl.split('.').at(-1),
      ].includes(x),
    ),
  )
  return body
}
export function splitPlan(t: Target, raw: string, facts: string[]): Split | null {
  try {
    const proof = safe(t, raw)
    if (![1, 2].includes(facts.length) || new Set(facts.map(flat)).size !== facts.length)
      return null
    const names = facts.map((_, i) => name(i))
    if (words(proof).some((s) => s.startsWith('psFact') && !names.includes(s))) return null
    for (const [i, f] of facts.entries()) {
      if (
        !words(proof).includes(name(i)) ||
        f.length > 950 ||
        f !== safe(t, f) ||
        /[\r\n;]|:=|\bpsFact|\bby\b/.test(f) ||
        ['', 'True', 'False', flat(t.goal)].includes(flat(f))
      )
        return null
      let depth = 0
      for (const c of f) {
        if (c === '(') depth++
        if (c === ')' && --depth < 0) return null
      }
      if (depth) return null
    }
    return { target: hash(t), proof, facts: [...facts] }
  } catch {
    return null
  }
}
export function declaration(t: Target, id: string, type: string, proof: string) {
  return (
    'set_option maxHeartbeats 4000000 in\ntheorem ' +
    id +
    ' : ' +
    type +
    ' := by\n  ' +
    safe(t, proof).replaceAll('\n', '\n  ') +
    '\n'
  )
}
export function conditional(t: Target, s: Split) {
  const assumptions = s.facts.map((f, i) => '(' + name(i) + ' : ' + f + ')').join(' ')
  return (
    importLine(t) +
    declaration(t, 'psConditional ' + assumptions, originalType(t), s.proof) +
    '#print axioms psConditional\n'
  )
}
export function helper(t: Target, s: Split, i: number, body: string) {
  return (
    importLine(t) + declaration(t, name(i), s.facts[i], body) + '#print axioms ' + name(i) + '\n'
  )
}
export function direct(t: Target, body: string) {
  return importLine(t) + declaration(t, 'OMA.solution', originalType(t), body)
}
export function assemble(t: Target, s: Split, proofs: string[]) {
  assert.deepEqual(splitPlan(t, s.proof, s.facts), s)
  assert.equal(proofs.length, s.facts.length)
  const declarations = s.facts.map((f, i) => {
    assert(!words(proofs[i]).some((w) => w.startsWith('psFact')))
    return declaration(t, name(i), f, proofs[i])
  })
  const full = (drop = -1) =>
    importLine(t) +
    declarations.filter((_, i) => i !== drop).join('') +
    declaration(t, 'OMA.solution', originalType(t), s.proof)
  return { code: full(), without: declarations.map((_, i) => full(i)) }
}
