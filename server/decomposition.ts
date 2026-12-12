import { z } from 'zod'
import { proposition, symbolFor } from './lemmas.ts'
import { proofBody } from './proofs.ts'
import type { Problem } from '../shared.ts'

const label = z.string().regex(/^h[1-8]$/)
const node = z.object({ key: label, statement: z.string(), needs: z.array(label).max(7) }).strict()
const boundedGraph = (maxSteps: number) =>
  z
    .object({
      steps: z.array(node).min(1).max(maxSteps),
      roots: z.array(label).min(1).max(maxSteps),
    })
    .strict()
export const graphSchema = boundedGraph(8)
export function plannerSchema(maxSteps: number) {
  if (!Number.isInteger(maxSteps) || maxSteps < 1 || maxSteps > 8)
    throw Error('No valid planning budget')
  return z.toJSONSchema(boundedGraph(maxSteps))
}
export type Graph = z.infer<typeof graphSchema>
export type Step = Graph['steps'][number]

function plainGoal(t: Problem) {
  return t.goal
    .replace(/^theorem\s+[^\s:]+\s*:\s*/u, '')
    .replace(/\s+/g, ' ')
    .trim()
}
const normalize = (s: string) => s.replace(/[()\s]/gu, '')
// Only allow one connected plan with named prerequisites and a reserved synthesis slot.
export function validateGraph(raw: unknown, target: Problem, remaining: number): Graph {
  const g = graphSchema.parse(raw)
  if (g.steps.length >= remaining) throw Error('Reserve a final proposal')
  const steps = new Map(g.steps.map((n) => [n.key, n]))
  if (steps.size !== g.steps.length) throw Error('Duplicate step')
  const pending = new Set<string>()
  const ordered = new Set<Step>()
  const statements = new Set([normalize(plainGoal(target))])
  for (const n of g.steps) {
    n.statement = proposition(n.statement)
    const key = normalize(n.statement)
    if (
      statements.has(key) ||
      n.statement.includes(target.id) ||
      /\b(?:OMA|type_of)\b/.test(n.statement)
    )
      throw Error('Repeated step or target')
    if (!/[=≠≤≥<>∣∈∀∃↔→∧∨]/u.test(key) && !n.statement.includes(' '))
      throw Error('Uninformative claim')
    const eq = key.split('=')
    if (eq.length === 2 && eq[0] === eq[1]) throw Error('Reflexive claim')
    statements.add(key)
  }
  function visit(keys: string[]) {
    if (new Set(keys).size !== keys.length) throw Error('Repeated edge')
    for (const k of keys) {
      if (pending.has(k)) throw Error('Cyclic graph')
      const n = steps.get(k)
      if (!n) throw Error('Missing prerequisite')
      if (ordered.has(n)) continue
      pending.add(k)
      visit(n.needs)
      pending.delete(k)
      ordered.add(n)
    }
  }
  visit(g.roots)
  if (ordered.size !== steps.size) throw Error('Unreachable step')
  return { steps: [...ordered], roots: g.roots }
}
export function frontier(g: Graph, checked: ReadonlyMap<string, unknown>) {
  return g.steps.filter((n) => !checked.has(n.key) && n.needs.every((key) => checked.has(key)))
}

// Conservative deterministic planner for closed conjunctions and equivalences.
// More general statements use the structured planner. Lean checks every proposed type.
export function splitGoal(t: Problem, remaining: number, definitions = '') {
  let s = plainGoal(t)
  // The submitted theorem lives outside the source namespace. Only qualify
  // simple, unambiguous definitions in the reviewed declaration prefix.
  const scopes = [...definitions.matchAll(/^\s*namespace\s+(\S+)/gm)]
  if (scopes.length) {
    const ns = scopes[0][1]
    if (
      scopes.length !== 1 ||
      !/^[A-Za-z_]\w*$/.test(ns) ||
      !t.id.startsWith(ns + '.') ||
      /^\s*end\b/m.test(definitions)
    )
      return
    const local = definitions.slice(scopes[0].index)
    const names = new Set(
      [...local.matchAll(/^\s*(?:noncomputable\s+)?def\s+([\w']+)(?=\s|:)/gm)].map((m) => m[1]),
    )
    s = s.replace(/(?<![\p{L}\p{N}_.'])[\p{L}_][\p{L}\p{N}_']*(?![\p{L}\p{N}_.'])/gu, (name) =>
      names.has(name) ? ns + '.' + name : name,
    )
  }
  if (/[∀∃,]|\b(?:fun|let|theorem)\b/u.test(s)) return
  let depth = 0
  const operators: { op: string; at: number }[] = []
  for (let i = 0; i < s.length; i++) {
    if ('([{⟨'.includes(s[i])) depth++
    if (')]}⟩'.includes(s[i]) && --depth < 0) return
    if (depth === 0 && '∧↔→∨'.includes(s[i])) operators.push({ op: s[i], at: i })
  }
  if (depth || operators.length !== 1 || remaining < 3) return
  const { op, at } = operators[0]
  if (op !== '∧' && op !== '↔') return
  const a = s.slice(0, at).trim(),
    b = s.slice(at + 1).trim()
  const parts = op === '∧' ? [a, b] : ['(' + a + ') → (' + b + ')', '(' + b + ') → (' + a + ')']
  const graph = validateGraph(
    {
      steps: parts.map((statement, i) => ({ key: 'h' + (i + 1), statement, needs: [] })),
      roots: ['h1', 'h2'],
    },
    t,
    remaining,
  )
  return { graph, proof: proofBody('exact ⟨' + parts.map(symbolFor).join(', ') + '⟩') }
}
