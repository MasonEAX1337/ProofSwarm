import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { contestWorker } from '../../server/mathlib.ts'
import { proofBody, InvalidProof } from '../../server/proofs.ts'
import { sha } from '../../verifier/official/pins.ts'
import { candidate } from './verify.ts'
import { checks, missing, mentions, type Repair } from './premises.ts'

const plugin = readFileSync(new URL('./type-fit.lean', import.meta.url), 'utf8')
const edit = z
  .object({ start: z.int().positive(), stop: z.int().positive(), term: z.boolean() })
  .strict()
const hit = z.object({ name: z.string(), complete: z.boolean(), edit: edit.nullable() }).strict()
const events = z.array(hit).max(16).nullable()
export type Fit = z.infer<typeof hit>

export function query(c: Repair) {
  const { task, proof, name, source } = c
  assert(task.split === 'Valid' && task.opens && missing(c) === name && proofBody(proof) === proof)
  const names = c.suggestions.map((x) => x.name)
  assert(names.length > 0 && names.length <= 8 && !names.includes(name))
  checks([...names, name]) // same restricted grammar as catalog lookup
  assert(!/ps_fit|PSFit|PS_FIT/.test(proof))
  const original = candidate(task, { kind: 'direct', proof })
  assert.equal(sha(original), source)
  const pos = original.indexOf('\ntheorem candidate ')
  assert(pos > 0)
  const header = original
    .slice(0, pos)
    .replace('import Mathlib\n', 'import Mathlib\n' + plugin + '\n')
  const marker = '  ps_fit ' + JSON.stringify(name) + ' ' + JSON.stringify(names)
  const prefix = header + '\nexample ' + task.statement + ' := by\n'
  const body = proof
    .split('\n')
    .map((s) => '    ' + s)
    .join('\n')
  const top = prefix + marker + '\n'
  const code = top + body + '\n'
  return {
    code,
    source,
    name,
    names,
    body,
    offset: Buffer.byteLength(top),
    line: prefix.split('\n').length,
  }
}

type Query = ReturnType<typeof query>
export function parse(q: Query, raw: { code: number; out: string }) {
  assert(raw.code === 1 && raw.out.trim() && Buffer.byteLength(raw.out) <= 2 ** 20)
  const errors = raw.out
    .trim()
    .split('\n')
    .map((l) => {
      const m = JSON.parse(l)
      assert(
        m.fileName === 'Helper.lean' &&
          Number.isInteger(m.pos.line) &&
          typeof m.data === 'string' &&
          ['error', 'warning', 'information'].includes(m.severity),
      )
      return m
    })
    .filter((m) => m.severity === 'error')
  assert(
    errors.length > 0 && errors.every((m) => m.pos.line >= q.line),
    'Instrumentation or header error',
  )
  if (errors.length !== 1 || !errors[0].data.startsWith('PS_FIT ')) return null
  const m = errors[0]
  assert(!m.caption && m.pos.line === q.line && m.pos.column === 2)
  const data = events.parse(JSON.parse(m.data.slice(7)))
  let last = -1
  for (const x of data ?? []) {
    const i = q.names.indexOf(x.name) * 2 + Number(!!x.edit)
    assert(i > last && (!x.complete || x === data?.at(-1)))
    last = i
    if (x.edit) reconstruct(q, x)
  }
  return data
}

// Materialize only a whitelisted identifier replacement or the fixed
// application tactic. Never paste rendered goals or a returned proof term.
export function reconstruct(q: Query, x: Pick<Fit, 'name' | 'edit'>) {
  const { name, edit } = x
  assert(q.names.includes(name))
  let out: string
  if (edit) {
    const bytes = Buffer.from(q.body)
    const a = edit.start - q.offset,
      b = edit.stop - q.offset
    assert(0 <= a && a < b && b <= bytes.length)
    const site = bytes.subarray(a, b).toString()
    assert(!site.includes('\uFFFD') && mentions(site, q.name))
    const tactic = (edit.term ? 'by ' : '') + 'solve | apply ' + name + ' <;> assumption'
    out = bytes.subarray(0, a).toString() + tactic + bytes.subarray(b).toString()
  } else {
    out = q.body.replaceAll(
      new RegExp(
        "(?<![\\p{L}\\p{M}\\p{N}_.'])" +
          q.name.replaceAll('.', '\\.') +
          "(?![\\p{L}\\p{M}\\p{N}_'])",
        'gu',
      ),
      name,
    )
  }
  assert(out !== q.body)
  const proof = out
    .split('\n')
    .map((l) => {
      assert(l.startsWith('    '))
      return l.slice(4)
    })
    .join('\n')
  try {
    return proofBody(proof)
  } catch (e) {
    if (e instanceof InvalidProof) return null
    throw e
  }
}

export function proposal(q: Query, hits: Fit[] | null) {
  const best = hits?.find((x) => x.complete)
  return best ? reconstruct(q, best) : null
}
export async function probe(c: Repair, ms = 60000) {
  const q = query(c)
  const raw = await contestWorker(q.code, ms)
  const hits = parse(q, raw)
  return { hits, proof: proposal(q, hits) }
}

// Keep all unchecked and partial alternatives. This signal is advisory for
// writers, never a reason to filter the original candidate list.
export function prioritize(c: Repair, hits: Fit[] | null) {
  const priority = (name: string) =>
    hits?.some((h) => h.name === name && h.complete)
      ? 0
      : hits?.some((h) => h.name === name)
        ? 1
        : 2
  return [...c.suggestions].sort((x, y) => priority(x.name) - priority(y.name))
}
