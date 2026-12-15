import assert from 'node:assert/strict'
import { contestWorker } from '../../server/mathlib.ts'
import type { Parent } from './targeted-panel.ts'
import { submissionText } from './submissions.ts'

// Conservative syntax subset. Private/generated names, notation, quoted
// identifiers and anything that could start another command are out of scope.
const identifier = /^[\p{L}][\p{L}\p{M}\p{N}_']*(?:\.[\p{L}][\p{L}\p{M}\p{N}_']*)*$/u
const clean = (s: string) => s.length <= 180 && identifier.test(s) && !s.includes('\n')
export const mentions = (script: string, name: string) =>
  clean(name) &&
  new RegExp(
    "(?<![\\p{L}\\p{M}\\p{N}_.'])" + name.replaceAll('.', '\\.') + "(?![\\p{L}\\p{M}\\p{N}_'])",
    'u',
  ).test(script)
export function unknowns(log: string) {
  return [...log.matchAll(/^Unknown (?:constant|identifier) `([^`\n]+)`/gm)]
    .map((m) => m[1])
    .filter(clean)
}
export function missing(p: Pick<Parent, 'proof' | 'log'>) {
  const n = p.log.match(/^Unknown (?:constant|identifier) `([^`\n]+)`/)?.[1]
  return n && /[._]/.test(n) && mentions(p.proof, n) ? n : null
}
const words = (name: string) => [
  ...new Set(
    name
      .replace(/([a-z])([A-Z])/g, '$1_$2')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean),
  ),
]
const grams = (name: string) => {
  const s = '^' + name.toLowerCase() + '$'
  return new Set(Array.from({ length: s.length - 2 }, (_, i) => s.slice(i, i + 3)))
}
export type Query = { name: string; statement: string }
export type Entry = { name: string; signature: string }
export type Repair = Parent & { name: string; suggestions: Entry[] }

// Rare components of the failed name carry more weight. Use character
// trigrams for spelling, and weaker context from the theorem statement.
export function rank(names: string[], queries: Query[]) {
  const terms = names.map(words)
  const freq = new Map<string, number>()
  for (const xs of terms) for (const x of xs) freq.set(x, 1 + (freq.get(x) ?? 0))
  const weight = (x: string) => Math.log(1 + names.length / (freq.get(x) ?? 1))
  const mass = (xs: string[]) => xs.reduce((s, x) => s + weight(x), 0)
  const weights = terms.map(mass)
  return queries.map(({ name, statement }) => {
    assert(clean(name))
    const q = words(name),
      wanted = new Set(q),
      total = mass(q)
    const context = new Set(words(statement).filter((x) => x.length > 2))
    const shape = grams(name)
    const scored = []
    for (let i = 0; i < names.length; i++) {
      const n = names[i]
      if (n === name) continue
      let overlap = 0,
        extra = 0
      for (const x of terms[i]) {
        if (wanted.has(x)) overlap += weight(x)
        else if (context.has(x)) extra += weight(x)
      }
      if (!overlap && !(n.length >= 4 && n.slice(0, 3) === name.slice(0, 3))) continue
      const g = grams(n)
      let common = 0
      for (const x of g) if (shape.has(x)) common++
      const score =
        (2 * overlap + 0.25 * extra) / (total + weights[i]) + (1.5 * common) / (g.size + shape.size)
      if (score >= 0.36) scored.push({ n, score })
    }
    return scored
      .sort((a, b) => b.score - a.score || (a.n < b.n ? -1 : 1))
      .slice(0, 12)
      .map((x) => x.n)
  })
}
export function checks(names: string[]) {
  assert(
    names.length > 0 &&
      names.length <= 400 &&
      names.every(clean) &&
      new Set(names).size === names.length,
  )
  return [
    'import Mathlib',
    'set_option pp.universes false',
    ...names.map((n) => '#check ' + n),
    '',
  ].join('\n')
}
export function signatures(names: string[], result: { code: number; out: string }) {
  assert(result.code === 0 || result.code === 1)
  const found = new Map<string, string>()
  const seen = new Set<number>()
  for (const line of result.out.trim().split('\n')) {
    const m = JSON.parse(line)
    if (m.severity === 'warning') continue
    const i = m.pos.line - 3
    const n = names[i]
    assert(m.fileName === 'Helper.lean' && n && !seen.has(i) && typeof m.data === 'string')
    seen.add(i)
    if (m.severity === 'error') continue
    assert.equal(m.severity, 'information')
    const text = m.data
      .replace(/^([^ ]+?)\.\{[^{}]*\}(?= )/, '$1')
      .replace(/\s+/g, ' ')
      .trim()
    if (text.startsWith(n + ' ') && text.includes(' : ') && text.length <= 650) found.set(n, text)
  }
  assert.equal(seen.size, names.length)
  return found
}
export async function fetchTypes(names: string[]) {
  return contestWorker(checks(names), 120000)
}
export function shortlist(order: string[], types: Map<string, string>) {
  const suggestions: Entry[] = []
  let size = 0
  for (const name of order) {
    const signature = types.get(name)
    if (!signature || size + signature.length > 2400) continue
    size += signature.length
    suggestions.push({ name, signature })
    if (suggestions.length === 8) break
  }
  return suggestions
}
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
export function catalog(data: string) {
  const lines = data.trimEnd().split('\n')
  const header = lines.shift()
  assert.equal(lines.pop(), 'PS_END')
  assert.equal(header, 'PS_NAMES ' + lines.length)
  return [...new Set(lines.filter(clean))].sort()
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
