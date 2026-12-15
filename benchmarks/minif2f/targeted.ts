import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { contestWorker } from '../../server/mathlib.ts'
import { proofBody } from '../../server/proofs.ts'
import { candidate, inspect } from './verify.ts'
import { extract, type Task } from './panel.ts'
import { sha } from '../../verifier/official/pins.ts'

const plugin = ['progress.lean', 'locate.lean']
  .map((p) => readFileSync(new URL('./' + p, import.meta.url), 'utf8'))
  .join('\n')
const marker = '  ps_locate'
const offset = z.int().positive()
const location = z
  .object({
    name: z.string().min(1),
    gap: z.string().min(1),
    start: offset,
    rhs: offset,
    stop: offset,
  })
  .strict()
export type Gap = {
  source: string
  name: string
  goal: string
  start: number
  stop: number
  head: string
}

export function probe(t: Task, raw: string) {
  const proof = proofBody(raw)
  assert(t.split === 'Valid' && !/ps_locate|ps_progress|PSProgress/.test(proof))
  const original = candidate(t, { kind: 'direct', proof })
  const at = original.indexOf('\ntheorem candidate ')
  assert(at > 0)
  const header = original
    .slice(0, at)
    .replace('import Mathlib\n', 'import Mathlib\n' + plugin + '\n')
  const lines = proof.split('\n')
  const scope = lines[0].trimEnd() === 'classical' ? ['  ' + lines.shift()!] : []
  const code = [
    header,
    'example ' + t.statement + ' := by',
    ...scope,
    marker,
    ...lines.map((x) => '    ' + x),
    '',
  ].join('\n')
  return { code, proof, scope: scope.length, source: sha(original) }
}

// Lean returns UTF-8 byte positions. Constrain the edit to a standalone
// declaration, including its indented continuation lines. Never parse a
// displayed pretty-printed proposition back into the proof.
export function locate(
  input: ReturnType<typeof probe>,
  out: { code: number; out: string },
): Gap | null {
  assert(
    out.code === 1 && out.out.trim().length && Buffer.byteLength(out.out) <= 2 ** 20,
    'Unexpected diagnostic exit',
  )
  const { code, proof, scope, source } = input
  const markerLine = code.split('\n').indexOf(marker) + 1
  assert(markerLine > 0)
  const errors = out.out
    .trim()
    .split('\n')
    .map((x) => {
      const m = JSON.parse(x)
      assert(
        m.fileName === 'Helper.lean' &&
          Number.isInteger(m.pos?.line) &&
          typeof m.data === 'string' &&
          ['error', 'warning', 'information'].includes(m.severity),
      )
      return m
    })
    .filter((x) => x.severity === 'error')
  assert(errors.length && errors.every((m) => m.pos.line >= markerLine), 'Invalid instrumentation')
  if (errors.length !== 1 || !errors[0].data.startsWith('PS_LOCATE ')) return null
  const m = errors[0]
  assert(m.pos.line === markerLine && m.pos.column === 2 && !m.caption)
  const loc = location.nullable().parse(JSON.parse(m.data.slice('PS_LOCATE '.length)))
  if (!loc) return null
  const buf = Buffer.from(code)
  const { start: a, rhs: b, stop: c, name, gap: goal } = loc
  assert(a < b && b < c && c <= buf.length)
  const pre = buf.subarray(0, a).toString()
  const head = buf.subarray(a, b).toString().trimEnd()
  if (
    !pre.endsWith('\n    ') ||
    !head.startsWith('have ' + name + ' :') ||
    !head.endsWith(':=') ||
    head.includes('\n') ||
    !/^[ \t]*\n/.test(buf.subarray(c).toString())
  )
    return null
  const start = pre.split('\n').length - 1 - markerLine + scope
  const stop = buf.subarray(0, c).toString().split('\n').length - markerLine + scope
  const lines = proof.split('\n')
  assert(start >= scope && stop > start && stop <= lines.length && lines[start].startsWith(head))
  if (
    stop === lines.length ||
    lines.slice(start + 1, stop).some((x) => x.trim() && !x.startsWith(' '))
  )
    return null
  return { source, name, goal, start, stop, head }
}

export function splice(t: Task, proof: string, gap: Gap, body: string) {
  const lines = proofBody(proof).split('\n')
  const { source, start, stop, head } = gap
  assert(sha(candidate(t, { kind: 'direct', proof })) === source)
  assert(
    start >= 0 &&
      start < stop &&
      stop < lines.length &&
      lines[start].startsWith(head) &&
      head.endsWith(':='),
  )
  const block = proofBody(body)
    .split('\n')
    .map((s) => '  ' + s)
  return proofBody(
    [...lines.slice(0, start), head + ' by', ...block, ...lines.slice(stop)].join('\n'),
  )
}

export async function controls() {
  const [t] = extract(
    'theorem algebra_gap (P Q : Prop) (a : P) (k : P → Q) : Q ∧ P := by\n  sorry',
    'Valid',
  ).rows
  const proof = 'classical\nhave h₁ : Q := by\n  exact a\nexact ⟨h₁, a⟩'
  const probeFor = async (p: string) => {
    const x = probe(t, p)
    return locate(x, await contestWorker(x.code, 120000, true))
  }
  const gap = await probeFor(proof)
  assert(gap && gap.name === 'h₁' && gap.goal === 'Q' && gap.start === 1 && gap.stop === 3)
  assert.equal(await probeFor(proof.replace('⟨h₁, a⟩', '⟨k a, a⟩')), null)
  for (const [text, want] of [
    ['exact k a', true],
    ['exact a', false],
  ] as const) {
    const code = candidate(t, { kind: 'direct', proof: splice(t, proof, gap, text) })
    assert.equal(inspect(code, 'candidate', await contestWorker(code, 120000, true)).ok, want)
  }
  return { located: 1, unused: 1, accepted: 1, rejected: 1 }
}
if (import.meta.main) console.log(await controls())
