import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { contestWorker } from '../../server/mathlib.ts'
import { proofBody } from '../../server/proofs.ts'
import type { Task } from './panel.ts'
import { candidate } from './verify.ts'

const diagnostic = readFileSync(new URL('./progress.lean', import.meta.url), 'utf8')
const count = z.int().nonnegative()
export const state = z
  .object({
    steps: count,
    total: z.int().positive(),
    facts: count,
    reduced: count,
    goals: count,
    gap: z.string().trim().min(1).nullable(),
  })
  .strict()
  .refine(
    (x) =>
      x.steps <= x.total &&
      x.facts <= x.steps &&
      x.reduced <= x.steps &&
      (!x.gap || (x.goals === 1 && x.steps < x.total)),
  )
export type State = z.infer<typeof state>
const marker = '  ps_progress'
function example(statement: string, proof: string, mode?: 'research') {
  const text = proofBody(proof, mode)
  assert(!/ps_progress|PSProgress/.test(text))
  return [
    'example ' + statement + ' := by',
    marker,
    ...text.split('\n').map((x) => '    ' + x),
  ].join('\n')
}
// Keep the original imports, options, scope and target definition. A probe
// creates only an anonymous example and always ends in an intentional error.
export function instrument(t: Task, proof: string) {
  assert(t.split === 'Valid' && (t.stratum === 'proofnet' || t.stratum === 'putnam') && t.opens)
  const original = candidate(t, { kind: 'direct', proof: 'skip' })
  const split = original.indexOf('\ntheorem candidate ')
  assert(split > 0)
  const header = original
    .slice(0, split)
    .replace('import Mathlib\n', 'import Mathlib\n' + diagnostic + '\n')
  return (
    header +
    '\n' +
    example(t.statement, proof, t.stratum === 'putnam' ? 'research' : undefined) +
    '\n'
  )
}
type Output = { code: number; out: string }
const prefix = 'PS_PROGRESS '
export function parseStates(source: string, result: Output) {
  assert(
    result.code === 1 && result.out.trim() && Buffer.byteLength(result.out) <= 2 ** 20,
    'Probe exit',
  )
  const lines = source.trimEnd().split('\n')
  const probes = lines.flatMap((x, i) => (x === marker ? [i + 1] : []))
  assert(probes.length)
  const errors = result.out
    .trim()
    .split('\n')
    .map((x) => {
      const m = JSON.parse(x)
      assert(
        m.fileName === 'Helper.lean' &&
          Number.isSafeInteger(m.pos?.line) &&
          typeof m.data === 'string' &&
          ['warning', 'information', 'error'].includes(m.severity),
        'Bad worker output',
      )
      return m
    })
    .filter((m) => m.severity === 'error')
  assert(errors.length > 0)
  if (errors.some((m) => !m.data.startsWith(prefix))) {
    // A malformed tactic can prevent the wrapper from running. Never
    // consume a partial report or silently drop a broken prelude.
    assert(
      probes.length === 1 &&
        errors.every(
          (m) =>
            m.pos.line >= probes[0] &&
            m.pos.line <= lines.length + 1 &&
            !/^runtime\.|^nested\.runtime\./.test(m.kind) &&
            !/heartbeats|recursion depth|out of memory|timed out|stack overflow|interrupted/i.test(
              m.data,
            ),
        ),
      'Unexpected instrumentation failure',
    )
    return [null]
  }
  assert.equal(errors.length, probes.length)
  return probes.map((line) => {
    const matches = errors.filter((m) => m.pos.line === line && m.pos.column === 2 && !m.caption)
    assert.equal(matches.length, 1)
    return state.parse(JSON.parse(matches[0].data.slice(prefix.length)))
  })
}

const controls: [string, string, Partial<State>][] = [
  [
    '(P Q : Prop) (a : P) (k : P → Q) : Q ∧ P',
    'have h : Q := k a\nconstructor\n· exact h\nfail',
    { steps: 3, goals: 1, facts: 1, reduced: 1, gap: null },
  ],
  [
    '(P Q : Prop) (k : P → Q) : Q',
    'have h : P := by fail\nexact k h',
    { steps: 0, facts: 0, goals: 1, gap: 'P' },
  ],
  ['(P Q : Prop) (q : Q) : Q', 'have h : P := by fail\nexact q', { gap: null, steps: 0 }],
  ['(P Q : Prop) : Q', 'have h : P := by fail\nexact h', { gap: null, steps: 0 }],
  ['(P : Prop) : P', 'have h : P := by fail\nexact h', { gap: null, steps: 0 }],
  ['(P : Prop) : P', 'have h : False := by fail\nexact h.elim', { gap: null, steps: 0 }],
  [
    '(P : Prop) (a : P) : P ∧ P',
    'have h := a\nhave u : True := by trivial\nconstructor\nfail',
    { steps: 3, facts: 0, goals: 2, reduced: 0 },
  ],
  [
    '(P Q : Prop) (a : P) (k : P → Q) : Q',
    'fail\nhave h : Q := k a\nexact h',
    { steps: 0, facts: 0, goals: 1 },
  ],
  [
    '(P Q : Prop) (k : P → Q) : Q',
    'have h : P := by exact unknownName\nexact k h',
    { steps: 0, facts: 0, goals: 1, gap: 'P' },
  ],
  [': True', 'trivial\nfail', { steps: 1, goals: 0 }],
]
export async function preflight() {
  const source = [
    'import Mathlib',
    diagnostic,
    'set_option autoImplicit false',
    'set_option maxHeartbeats 4000000',
    ...controls.map(([s, p]) => example(s, p)),
    '',
  ].join('\n')
  const reports = parseStates(source, await contestWorker(source, 60000, true))
  for (const [i, [, , expected]] of controls.entries()) {
    assert(reports[i])
    assert.deepEqual({ ...reports[i], ...expected }, reports[i], 'Progress control ' + i)
  }
  return reports.length
}
if (import.meta.main) {
  assert(process.argv.length === 3 && process.argv[2] === 'preflight')
  console.log({ controls: await preflight() })
}
