import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import type { Limits } from '../forecast/policy.ts'
import {
  conditional,
  direct,
  helper,
  importLine,
  splitPlan,
  type Split,
  type Target,
} from './assembly.ts'
import { reserveSeconds } from './erdos358.ts'
import { measuredSites } from './ladder-recovery.ts'
import { query, type Checked, type Query } from './ladder-lean.ts'

export const specialist = {
  key: 'specialist-01',
  writerSeconds: 1800,
  limits: { calls: 2, tokens: 130000, seconds: 7200 },
} as const
// Separate, one-shot follow-up. Never reopen the two-turn specialist study.
export const redirected = {
  key: 'redirected-01',
  limits: { calls: 1, tokens: 65000, seconds: 7200 },
} as const
export type Opening = {
  ledger: string
  proof: string
  rejection: Checked
  certificate: string
}
export type Handoff = { parent: string; source: string; split: Split; threads: string[] }

// No planning call. Reserve the four qualification checks and a complete
// specialist turn with confirmation, assembly, deletion and independent replay.
export function canDelegate(left: Limits) {
  return (
    left.calls >= 1 && left.tokens >= 65000 && left.seconds >= 4 * 380 + reserveSeconds('helper', 1)
  )
}

// Only promote a single top-level "have" with an explicit statement. Its proof
// is removed wholesale. Lean must separately establish closure and necessity.
export function gap(t: Target, code: string, v: Checked): Split | null {
  const sites = measuredSites(v)
  if (v.ok || v.source !== sha(code) || !sites?.length) return null
  const start = direct(t, 'skip').split('\n').length - 2
  const lines = code.split('\n')
  if (
    sites.some(
      ([l, c]) =>
        !Number.isSafeInteger(l) ||
        !Number.isSafeInteger(c) ||
        l < start + 1 ||
        l >= lines.length ||
        c < 0 ||
        c > Array.from(lines[l - 1]).length,
    )
  )
    return null
  const body = lines.slice(start, -1).map((l) => l.slice(2))
  try {
    if (code !== direct(t, body.join('\n')) || body.some((l) => l.includes('psFact'))) return null
  } catch {
    return null
  }
  const heads = body.flatMap((l, i) => (/^\S/.test(l) ? [i] : []))
  const first = sites[0][0] - 1 - start
  const i = heads.findLastIndex((h) => h <= first)
  const a = heads[i],
    b = heads[i + 1]
  if (a === undefined || b === undefined) return null
  const text = body.slice(a, b).join('\n')
  const m = /^have ([\p{L}][\p{L}\p{M}\p{N}_']*)\s*:\s*([\s\S]+?)\s*:=\s*by\b\s*/u.exec(text)
  if (!m) return null
  const prefix = m[0].split('\n')
  const proofLine = start + a + prefix.length
  const proofColumn = 2 + Array.from(prefix.at(-1)!).length
  if (
    m[0].length === text.length ||
    sites.some(([l, c]) => l < proofLine || l > start + b || (l === proofLine && c < proofColumn))
  )
    return null
  const [, local, raw] = m
  const statement = raw.replace(/\s+/g, ' ')
  const before = body.slice(0, a),
    after = body.slice(b).join('\n')
  const word = /[\p{L}\p{M}\p{N}_'!?.]+/gu
  if (before.join('\n').match(word)?.includes(local) || !after.match(word)?.includes(local))
    return null
  if (after.split('\n').some((l) => l.trim().match(/^(?:have|let|intro)\s+(\S+)/)?.[1] === local))
    return null
  const continuation = after.replace(word, (w) => (w === local ? 'psFact1' : w))
  return splitPlan(t, [...before, continuation].join('\n'), [statement])
}

// Inspect the binder in the elaborated proof, not just a textual occurrence.
function dependence(t: Target, code: string) {
  const tick = '`'
  const inspect =
    code
      .replace(importLine(t), importLine(t).trimEnd() + '\nimport Lean\n\n')
      .replace('#print axioms psConditional', '') +
    'run_cmd do\n  let some (.thmInfo info) := (← Lean.getEnv).find? ' +
    tick +
    'psConditional | throwError "missing conditional"\n' +
    '  let used := info.value.find? fun e => match e with\n' +
    '    | .lam n _ b _ => n.eraseMacroScopes == ' +
    tick +
    'psFact1 && b.hasLooseBVar 0\n' +
    '    | _ => false\n  if used.isSome then\n    Lean.logInfo "all dependencies present"\n' +
    '  else\n    Lean.logInfo "dependency absent"\n#print axioms psConditional\n'
  return query(t, inspect, 'term')
}

export async function qualifyGap(
  t: Target,
  s: Split,
  check: (q: Query, fresh?: boolean) => Promise<Checked>,
) {
  assert.equal(s.facts.length, 1)
  assert.deepEqual(splitPlan(t, s.proof, s.facts), s)
  const code = conditional(t, s)
  const accepted = await check(query(t, code, 'helper'))
  if (!accepted.ok) return false
  const blank = await check(query(t, helper(t, s, 0, 'skip'), 'helper'))
  if (blank.ok || !blank.log.includes('unsolved goals')) return false
  const cut = code.replace('(psFact1 : ' + s.facts[0] + ')', '')
  const missing = await check(query(t, cut, 'helper'))
  if (missing.ok || !missing.log.includes('Unknown identifier `psFact1`')) return false
  const use = await check(dependence(t, code), true)
  return use.ok && use.used === true
}

export function setupOnly(proof: string) {
  return /^(?:classical(?:[\s;]+|$))+$/.test(proof.trim())
}
