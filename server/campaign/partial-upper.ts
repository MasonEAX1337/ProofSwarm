import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { safe, splitPlan, helper, name, type Target, type Split } from './assembly.ts'
import { formatReminder, submission } from './erdos358.ts'
import { closedStep, qualifyFacts } from './paired-gaps.ts'
import { query, type Query, type Checked } from './ladder-lean.ts'

export const partialUpper = {
  key: 'partial-upper-01',
  limits: { calls: 1, tokens: 65000, seconds: 7200 },
} as const

// The explicit null option is available only to this study. Never save an abstention note.
export function partialSubmission(text: string) {
  try {
    const data = JSON.parse(text)
    if (
      data?.proof === null &&
      typeof data.note === 'string' &&
      data.note.length <= 1000 &&
      Object.keys(data).length === 2
    )
      return { ok: false as const, reason: 'abstained' as const }
  } catch {
    /* preserve the standard JSON error */
  }
  return submission(text)
}

export function partialPrompt(t: Target, task: string) {
  return [
    'Attempt a useful partial proof of the following closed proposition in Lean 4.33.1. You have one attempt. Use no tools, external sources, target declaration or sorry-based facts. You are outside the imported namespaces.',
    'Import: ' + t.module,
    task,
    'Your priority is a rigorous reduction to simpler mathematical obligations. A complete proof is welcome. An unfinished but substantive argument is useful. Choose the mathematics yourself.',
    'Start with classical if needed. Before any intro, put one or two independent intermediate results in top-level have blocks, each with an explicit closed type binding all variables, including hypotheses. Write each as have myName : ∀ ... := by followed by its own indented tactic lines. Use different names. Keep each type under 950 characters. Do not restate the target or assume a stronger version of it.',
    'Work on each local proof. If a step is difficult, give real tactics as far as you can and leave goals open there. Then return to column one and finish the main argument using those local results. We can isolate and test the unresolved steps automatically. Concentrate on a correct continuation even when a local proof is incomplete.',
    'Return JSON with proof and note. Put only the tactic body following := by in proof. No leading by, placeholders, comments, strings, tabs, #, @, backslashes or declarations. Limit 500 lines and 32000 characters. Leave note empty. If you cannot supply even a partial tactic attempt, use JSON null for proof. Never put prose in proof.',
    formatReminder,
  ].join('\n')
}

const words = /[\p{L}\p{M}\p{N}_'!?.]+/gu
type Step = { start: number; end: number; local: string; fact: string; body: string }
function reduce(t: Target, proof: string, steps: Step[]) {
  const replacements = new Map(steps.map((x, i) => [x.local, name(i)]))
  const rest = proof
    .split('\n')
    .filter((_, i) => !steps.some((x) => i >= x.start && i < x.end))
    .join('\n')
    .replace(words, (w) => replacements.get(w) ?? w)
  return splitPlan(
    t,
    rest,
    steps.map((x) => x.fact),
  )
}
// Recover a bounded independent prefix from the submitted tactics. Never turn
// clipped diagnostics or the writer's note into a proposition.
export function localSteps(t: Target, proof: string): Step[] | null {
  const lines = proof.split('\n')
  const heads = lines.flatMap((l, i) => (/^\S/.test(l) ? [i] : []))
  const steps: Step[] = []
  for (const [j, start] of heads.entries()) {
    if (lines[start].trim() === 'classical') continue
    if (!lines[start].startsWith('have ') || steps.length === 2) break
    const end = heads[j + 1]
    if (end === undefined) return null
    const text = lines.slice(start, end).join('\n').trimEnd()
    const m = /^have ([\p{L}][\p{L}\p{M}\p{N}_']*)\s*:\s*([\s\S]+?)\s*:=\s*by\b([\s\S]+)$/u.exec(
      text,
    )
    if (!m || !m[3].trim()) return null
    const [, local, raw, body] = m
    const fact = raw.replace(/\s+/g, ' ')
    if (
      /\b(True|False)\b/.test(fact) ||
      steps.some((x) => x.local === local || text.match(words)?.includes(x.local))
    )
      return null
    if (!lines.slice(end).join('\n').match(words)?.includes(local)) return null
    if (lines.slice(end).some((l) => l.trim().match(/^(?:have|let|intro)\s+(\S+)/)?.[1] === local))
      return null
    const content = body.replace(/^ *\n/, '').trimEnd()
    const indent = content.match(/^ */)![0].length
    const unindented = content
      .split('\n')
      .map((l) => l.slice(Math.min(indent, l.match(/^ */)![0].length)))
      .join('\n')
    try {
      steps.push({ start, end, local, fact, body: safe(t, unindented) })
    } catch {
      return null
    }
  }
  return steps.length && reduce(t, proof, steps) ? steps : null
}

export async function decomposeUpper(
  t: Target,
  parent: Split,
  proof: string,
  rejection: Checked,
  check: (q: Query, fresh: true) => Promise<Checked>,
) {
  assert(!rejection.ok && rejection.source === sha(helper(t, parent, 0, proof)))
  const target = { ...t, goal: parent.facts[0] }
  const steps = localSteps(target, proof)
  const blocks = []
  const open: Step[] = []
  const candidate = steps && reduce(target, proof, steps)
  if (!steps || !candidate) return { reason: 'no_blocks', qualified: false, blocks: [] }
  for (const [i, step] of steps.entries()) {
    const q = query(t, closedStep(target, candidate, i, step.body), 'helper')
    q.countErrors = true
    const v = await check(q, true)
    assert.equal(v.source, sha(q.code))
    blocks.push({
      name: step.local,
      statement: step.fact,
      line: step.start + 1,
      source: v.source,
      ok: v.ok,
      errors: v.errors ?? null,
    })
    if (!v.ok) open.push(step)
  }
  if (!open.length) return { reason: 'continuation_failed', qualified: false, blocks }
  const split = reduce(target, proof, open)
  const qualified = !!split && (await qualifyFacts(target, split, check, true))
  return {
    reason: qualified ? 'decomposed' : 'unqualified',
    qualified,
    blocks,
    split: qualified ? split : null,
  }
}
