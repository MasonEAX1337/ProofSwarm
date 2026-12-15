import { sha } from '../../verifier/official/pins.ts'
import type { Task } from './panel.ts'
import type { Gap } from './targeted.ts'
import { candidate } from './verify.ts'

// Zero-based proof lines. Store the start and last affected line of each
// diagnostic. Use the compiler column only to disambiguate an inline RHS.
export type ErrorSite = { line: number; column: number; last: number }
type Failure = { ok: boolean; source: string; log: string; limit?: string; sites?: ErrorSite[] }
type Span = Gap & { column: number }
const chars = (s: string) => Array.from(s).length

// Empty sites mean the error stream could not be mapped. Only legacy receipts
// lacking the field can fall back to text. This function cannot grant credit.
export function errorSites(code: string, proof: string, log: string, out: string): ErrorSite[] {
  try {
    const lines = code.split('\n')
    const body = proof.split('\n')
    const offset = lines.length - 3 - body.length
    if (
      !lines[offset - 1]?.endsWith(' := by') ||
      body.some((l, i) => lines[offset + i] !== '  ' + l)
    )
      return []
    const errors = out
      .trim()
      .split('\n')
      .map((row) => JSON.parse(row))
      .filter((m) => m.severity === 'error')
    if (
      !errors.length ||
      errors.length > 100 ||
      errors
        .map((m) => m.data)
        .join('\n')
        .slice(-4000) !== log
    )
      return []
    const valid = (p: { line: number; column: number }) =>
      Number.isSafeInteger(p.line) &&
      Number.isSafeInteger(p.column) &&
      p.line > offset &&
      p.line <= offset + body.length &&
      p.column >= 2 &&
      p.column <= chars(lines[p.line - 1])
    const sites: ErrorSite[] = []
    for (const m of errors) {
      const p = m.pos,
        end = m.endPos ?? p
      if (
        m.fileName !== 'Helper.lean' ||
        typeof m.data !== 'string' ||
        !valid(p) ||
        !valid(end) ||
        end.line < p.line ||
        (end.line === p.line && end.column < p.column)
      )
        return []
      sites.push({ line: p.line - offset - 1, column: p.column - 2, last: end.line - offset - 1 })
    }
    return sites
  } catch {
    return []
  }
}

const ident = /[\p{L}\p{N}\p{M}_'!?]/u
function occurrences(text: string, token: string) {
  const found: number[] = []
  if (!token) return found
  for (let i = text.indexOf(token); i >= 0; i = text.indexOf(token, i + token.length)) {
    if (ident.test(token[0]) && ident.test(text[i - 1] ?? '')) continue
    if (ident.test(token.at(-1)!) && ident.test(text[i + token.length] ?? '')) continue
    found.push(i)
  }
  return found
}

function spans(lines: string[], source: string) {
  const result: Span[] = []
  for (const [start, line] of lines.entries()) {
    const m = /^have ([\p{L}_][\p{L}\p{N}\p{M}_'!?]*) : (.+?) :=/u.exec(line)
    if (!m || m[1] === '_' || line.indexOf(':=') !== line.lastIndexOf(':=') || /;|<;>/.test(line))
      continue
    const [head, name, goal] = m
    if (!line.slice(head.length).trim() || ['True', 'False'].includes(goal.trim())) continue
    let stop = start + 1
    while (stop < lines.length && (!lines[stop].trim() || lines[stop].startsWith(' '))) stop++
    if (stop === lines.length || !occurrences(lines.slice(stop).join('\n'), name).length) continue
    while (!lines[stop - 1].trim()) stop--
    result.push({ name, goal, source, start, stop, head, column: chars(head) })
  }
  return result
}
function contains(g: Span, site: ErrorSite) {
  return (
    site.line >= g.start && site.last < g.stop && (site.line !== g.start || site.column >= g.column)
  )
}
const unique = <T>(items: T[]) => (items.length === 1 ? items[0] : undefined)

// Anchor quoted names, tactics or printed mismatch terms in the original
// script. Never insert a diagnostic into source or infer an edit from the
// number of declarations. Distinct unambiguous anchors must agree.
function fromText(proof: string, log: string, options: Span[]) {
  if (log.length >= 4000) return
  const tokens = new Set<string>()
  for (const m of log.matchAll(
    /(?:Unknown (?:constant|identifier)|Invalid field) `([^`\n]+)`|`([^`\n]+)` made no progress/g,
  ))
    tokens.add(m[1] ?? m[2])
  for (const m of log.matchAll(
    /^(?:Type mismatch(?:: After simplification, term)?|Application type mismatch: The argument|in the application)\n  ([^\n]+)/gm,
  ))
    if (m[1].trim().length >= 2) tokens.add(m[1].trim())
  const hits = new Set<Span>()
  for (const token of tokens) {
    const at = unique(occurrences(proof, token))
    if (at === undefined) continue
    const before = proof.slice(0, at).split('\n')
    const line = before.length - 1
    const g = unique(
      options.filter((g) => contains(g, { line, last: line, column: chars(before.at(-1)!) })),
    )
    if (!g) return
    hits.add(g)
  }
  for (const match of log.matchAll(/^⊢ (.+)$/gm)) {
    const g = unique(options.filter((x) => x.goal === match[1].trim()))
    if (g) hits.add(g)
  }
  return unique([...hits])
}

export function localize(task: Task, proof: string, failure: Failure): Gap | null {
  if (
    failure.ok ||
    failure.limit ||
    !failure.log.trim() ||
    /maximum|timeout|out of memory/i.test(failure.log)
  )
    return null
  if (sha(candidate(task, { kind: 'direct', proof })) !== failure.source) return null
  const lines = proof.split('\n')
  const options = spans(lines, failure.source)
  const sites = failure.sites
  let chosen: Span | undefined
  if (sites !== undefined) {
    if (
      !sites.length ||
      sites.some(
        (s) =>
          ![s.line, s.last, s.column].every(Number.isSafeInteger) ||
          s.line < 0 ||
          s.last < s.line ||
          s.last >= lines.length ||
          s.column < 0 ||
          s.column > chars(lines[s.line]),
      )
    )
      return null
    chosen = unique(options.filter((g) => sites.every((s) => contains(g, s))))
  } else chosen = fromText(proof, failure.log, options)
  if (!chosen) return null
  const { name, goal, source, start, stop, head } = chosen
  return { source, name, goal, start, stop, head }
}
