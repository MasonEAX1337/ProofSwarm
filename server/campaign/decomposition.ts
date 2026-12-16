import assert from 'node:assert/strict'
import type { Task } from '../../benchmarks/minif2f/panel.ts'
import { errorSites, type ErrorSite } from '../../benchmarks/minif2f/diagnostic-localization.ts'
import { boundedInspection } from '../../benchmarks/minif2f/verify.ts'
import { sha } from '../../verifier/official/pins.ts'
import { proofBody } from '../proofs.ts'
import { contestWorker } from '../mathlib.ts'
import { lostDependency } from './challenge.ts'
import { render, type IO, type Step } from './capability.ts'

type Check = NonNullable<Step['check']>
export type Located = Check & { sites: ErrorSite[] }
export type Split = {
  name: string
  fact: string
  helperStatement: string
  conditional: string
  blank: string
  deleted: string
}
const words = (s: string) => s.split(/[^\p{L}\p{N}\p{M}_'!?]+/u)
const flat = (s: string) => s.replace(/[\s()]/gu, '')
const named = /^(have|let) ([\p{L}_][\p{L}\p{N}\p{M}_'!?]*)\s*:\s*([\s\S]+?)\s*:=\s*([\s\S]+)$/u

// Require an exact agreement between the public statement and quantified form.
// Abstain on unusual binder shapes rather than reinterpreting the theorem.
function parts(t: Task) {
  if (t.statement === ': ' + t.proposition) return { binders: '', result: t.proposition }
  for (const match of t.statement.matchAll(/ : /g)) {
    const binders = t.statement.slice(0, match.index),
      result = t.statement.slice(match.index + 3)
    if (t.proposition === '∀ ' + binders + ', ' + result) return { binders, result }
  }
  return null
}
function taskWith(t: Task, binders: string, result: string) {
  const statement = (binders ? binders + ' ' : '') + ': ' + result
  const proposition = binders ? '∀ ' + binders + ', ' + result : result
  return { ...t, statement, proposition, statementHash: sha(proposition) }
}
function safeType(s: string) {
  if (
    !s.trim() ||
    /[\r\n;]/.test(s) ||
    /\b(?:by|psCondition|psBridge|psCheckedFact|PSGoal|candidate)\b/.test(s)
  )
    return false
  try {
    proofBody(s, 'research')
  } catch {
    return false
  }
  let depth = 0
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')' && --depth < 0) return false
  }
  return depth === 0
}
function split(
  t: Task,
  name: string,
  goal: string,
  closed: string,
  conditional: string,
  deleted: string,
): Split | null {
  const p = parts(t)
  if (
    !p ||
    !safeType(goal) ||
    ['', 'False', 'True', p.result, t.proposition].some((s) => flat(s) === flat(goal))
  )
    return null
  const helper = taskWith(t, p.binders, closed)
  const assumption = taskWith(t, (p.binders + ' (' + name + ' : ' + closed + ')').trim(), p.result)
  return {
    name,
    fact: helper.proposition,
    helperStatement: helper.statement,
    conditional: render(assumption, conditional),
    blank: render(helper, 'skip'),
    deleted: render(t, deleted),
  }
}

// A planner may supply a single explicit unproved subgoal and its continuation.
// Neither is ever installed in a solution until a separate closed proof passes.
export function proposed(t: Task, body: string, goal: string) {
  if (!words(body).includes('psBridge') || goal.includes(':=')) return null
  return split(t, 'psBridge', goal, goal, body, body)
}

// Recover exact error ranges from a fresh isolated check of the archived bytes.
// Legacy text-only messages are never guessed into locations.
export async function locate(t: Task, proof: string, v: Check): Promise<Located> {
  const code = render(t, proof)
  assert(!v.ok && v.source === sha(code))
  const raw = await contestWorker(code, 180000)
  const result = boundedInspection(code, raw)
  assert(!result.ok && result.log === v.log && raw.worker !== v.worker)
  return { ...v, worker: raw.worker, sites: errorSites(code, proof, v.log, raw.out) }
}

export function fromRejection(t: Task, proof: string, v: Located): Split | null {
  if (
    v.ok ||
    v.source !== sha(render(t, proof)) ||
    !v.errors ||
    v.sites.length !== v.errors ||
    !v.diagnostic ||
    /maximum|timeout|out of memory|bounded checker limit/i.test(v.log) ||
    words(proof).includes('psCondition')
  )
    return null
  const lines = proof.split('\n')
  if (
    v.sites.some(
      (s) =>
        ![s.line, s.last, s.column].every(Number.isSafeInteger) ||
        s.line < 0 ||
        s.last < s.line ||
        s.last >= lines.length ||
        s.column < 0 ||
        s.column > Array.from(lines[s.line]).length,
    )
  )
    return null
  const blocks = lines
    .flatMap((line, i) => (/^\S/.test(line) ? [i] : []))
    .map((start, i, all) => {
      const stop = all[i + 1] ?? lines.length,
        text = lines.slice(start, stop).join('\n').trimEnd()
      return { start, stop, text, match: named.exec(text) }
    })
  const hits = blocks.filter(
    (b) => b.match?.[1] === 'have' && v.sites.every((s) => s.line >= b.start && s.last < b.stop),
  )
  if (hits.length !== 1) return null
  const { start, stop, match, text } = hits[0]
  const [, , name, type, body] = match!
  const head = text.slice(0, -body.length).split('\n')
  const line = start + head.length - 1
  if (
    name === '_' ||
    blocks.filter((b) => b.match?.[2] === name).length !== 1 ||
    v.sites.some(
      (s) => s.line < line || (s.line === line && s.column < Array.from(head.at(-1)!).length),
    )
  )
    return null
  const before = lines.slice(0, start),
    after = lines.slice(stop)
  if (!words(after.join('\n')).includes(name)) return null
  const goal = type.replace(/\s+/g, ' ')
  let closed = goal
  const args: string[] = []
  // Take the transitive closure in reverse declaration order. Definitions
  // retain their values. A local proof becomes a quantified hypothesis.
  for (const b of blocks.slice().reverse()) {
    if (b.start >= start || !b.match) continue
    const [, kind, id, ty, rhs] = b.match
    if (!words(closed).includes(id)) continue
    if (!safeType(ty) || blocks.filter((x) => x.match?.[2] === id).length !== 1) return null
    if (kind === 'let') {
      if (!safeType(rhs)) return null
      closed = '(let ' + id + ' : ' + ty + ' := ' + rhs + '; ' + closed + ')'
    } else {
      closed = '∀ (' + id + ' : ' + ty + '), ' + closed
      args.unshift(id)
    }
  }
  const apply =
    'have ' + name + ' : ' + goal + ' := psCondition' + args.map((x) => ' ' + x).join('')
  const c = [...before, apply, ...after].join('\n'),
    d = [...before, ...after].join('\n')
  if (c.length > 32000) return null
  const candidate = split(t, 'psCondition', goal, closed, c, d)
  return candidate && { ...candidate, name }
}
export async function qualify(s: Split, check: IO['check']) {
  const implication = await check(s.conditional)
  const deletion = await check(s.deleted)
  const blank = await check(s.blank)
  assert(
    implication.source === sha(s.conditional) &&
      deletion.source === sha(s.deleted) &&
      blank.source === sha(s.blank) &&
      new Set([implication.worker, deletion.worker, blank.worker]).size === 3,
  )
  assert(
    ![implication, deletion, blank].some(
      (x) => x.log === 'Declaration exceeded the bounded checker limit',
    ),
  )
  // Reject a value binder masquerading as an independently provable proposition.
  const qualified =
    !blank.ok &&
    blank.errors === 1 &&
    blank.log.startsWith('unsolved goals') &&
    implication.ok &&
    lostDependency(s.name, deletion.ok, deletion.diagnostic ?? '')
  return { implication, deletion, blank, qualified }
}
