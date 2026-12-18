// The original paired extractor preserves its offline verdict.
import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import {
  conditional,
  direct,
  helper,
  importLine,
  name,
  originalType,
  splitPlan,
  type Split,
  type Target,
} from './assembly.ts'
import { query, type Query, type Checked } from './ladder-lean.ts'
import { measuredSites } from './ladder-recovery.ts'
import { selectGap } from './selection.ts'

// Partition a complete set of diagnostics, without editing the archived report.
// Project real probe sites or the actual located error headers for each block.
export function pairedGaps(t: Target, code: string, v: Checked): Split | null {
  const sites = measuredSites(v)
  if (v.ok || sha(code) !== v.source || !sites?.length) return null
  const start = direct(t, 'skip').split('\n').length - 2
  const lines = code.split('\n')
  const heads = lines.flatMap((s, i) => (i >= start && /^  \S/.test(s) ? [i] : []))
  const blocks = new Map<number, typeof sites>()
  for (const site of sites) {
    const head = heads.findLast((h) => h < site[0])
    if (head === undefined || !lines[head].startsWith('  have ')) return null
    if (!blocks.has(head)) blocks.set(head, [])
    blocks.get(head)!.push(site)
  }
  if (blocks.size !== 2) return null
  const facts: string[] = [],
    replace = new Map<string, string>(),
    removed = new Set<number>()
  const word = /[\p{L}\p{M}\p{N}_'!?.]+/gu
  for (const head of [...blocks.keys()].sort((a, b) => a - b)) {
    const end = heads[heads.indexOf(head) + 1]
    const local = lines[head].match(/^  have ([\p{L}][\p{L}\p{M}\p{N}_']*)\s*:/u)?.[1]
    if (!local || replace.has(local) || end === undefined) return null
    const group = blocks.get(head)!
    const subset = v.probe
      ? { ...v, probe: { ...v.probe, sites: group } }
      : {
          ...v,
          log:
            'does not compile\n' +
            v.log
              .split('\n')
              .filter((line) => {
                const pos = line.match(/^OMASubmission_\d+\.lean:(\d+):(\d+): error:/)
                return pos && group.some(([l, c]) => l === Number(pos[1]) && c === Number(pos[2]))
              })
              .join('\n'),
        }
    const { split } = selectGap(t, code, subset)
    if (!split || measuredSites(subset)?.length !== group.length) return null
    // Neither proof may rely on the other. Use the original top-level order.
    if (
      lines
        .slice(head, end)
        .join('\n')
        .match(word)
        ?.some((w) => replace.has(w))
    )
      return null
    replace.set(local, name(facts.length))
    facts.push(split.facts[0])
    for (let i = head; i < end; i++) removed.add(i)
  }
  const proof = lines
    .slice(start, -1)
    .flatMap((line, i) => (removed.has(start + i) ? [] : [line.slice(2)]))
    .join('\n')
    .replace(word, (w) => replace.get(w) ?? w)
  return splitPlan(t, proof, facts)
}

function dependencies(t: Target, code: string, count: number) {
  const body =
    count === 1
      ? '    | .lam n _ body _ => n.eraseMacroScopes == `psFact1 && body.hasLooseBVar 0'
      : '    | .lam n _ (.lam m _ body _) _ =>\n' +
        '      n.eraseMacroScopes == `psFact1 && m.eraseMacroScopes == `psFact2 &&\n' +
        '        body.hasLooseBVar 1 && body.hasLooseBVar 0'
  const inspect =
    code
      .replace(importLine(t), importLine(t).trimEnd() + '\nimport Lean\n\n')
      .replace('#print axioms psConditional\n', '') +
    `run_cmd do
  let some (.thmInfo info) := (← Lean.getEnv).find? \`psConditional | throwError "missing conditional"
  let both := match info.value with
${body}
    | _ => false
  if both then
    Lean.logInfo "all dependencies present"
  else
    Lean.logInfo "dependency absent"
#print axioms psConditional
`
  return query(t, inspect, 'term')
}

export async function qualifyPair(
  t: Target,
  s: Split,
  check: (q: Query, fresh: true) => Promise<Checked>,
) {
  assert.equal(s.facts.length, 2)
  return qualifyFacts(t, s, check, false)
}

export function closedStep(t: Target, s: Split, i: number, body: string) {
  return helper(t, s, i, body).replace(
    importLine(t),
    () => importLine(t) + 'set_option autoImplicit false in\n',
  )
}

// Only controller-supplied targets may replace the original catalogue type.
export async function qualifyFacts(
  t: Target,
  s: Split,
  check: (q: Query, fresh: true) => Promise<Checked>,
  explicit: boolean,
  classical = false,
) {
  assert.deepEqual(splitPlan(t, s.proof, s.facts), s)
  const scope = (code: string) =>
    classical
      ? code.replace(importLine(t), () => importLine(t) + 'open scoped Classical\n\n')
      : code
  const template = conditional(t, s)
  const code = scope(
    explicit
      ? template
          .replace(originalType(t), () => '(' + t.goal + ')')
          .replace(importLine(t), () => importLine(t) + 'set_option autoImplicit false in\n')
      : template,
  )
  const workers = new Set<string>()
  async function verify(q: Query) {
    const v = await check(q, true)
    assert(v.source === sha(q.code) && v.worker && !workers.has(v.worker))
    workers.add(v.worker)
    return v
  }
  if (!(await verify(query(t, code, 'helper'))).ok) return false
  for (const [i, fact] of s.facts.entries()) {
    const q = query(t, scope((explicit ? closedStep : helper)(t, s, i, 'skip')), 'helper')
    if (explicit) q.countErrors = true
    const blank = await verify(q)
    if (explicit && blank.errors !== 1) return false
    if (blank.ok || !blank.log.includes('unsolved goals')) return false
    const cut = code.replace('(' + name(i) + ' : ' + fact + ')', '')
    const missing = await verify(query(t, cut, 'helper'))
    if (missing.ok || !missing.log.includes('Unknown identifier `' + name(i) + '`')) return false
  }
  const use = await verify(dependencies(t, code, s.facts.length))
  return use.ok && use.used === true
}
