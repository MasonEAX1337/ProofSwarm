// Follow-up controls. Preserve the historical ledger and all original verdicts.
import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import type { Restriction } from '../proofs.ts'
import { leanFailure } from './official.ts'
import {
  declaration,
  helper,
  importLine,
  name,
  originalType,
  splitPlan,
  type Split,
  type Target,
} from './assembly.ts'
import type { Checked } from './ladder-lean.ts'

type Probe = { code: number; worker: string; out: string }
type Site = [number, number]
export type Diagnostic = {
  log: string
  probe?: { worker: string; digest: string; sites?: Site[]; feedback?: string }
}
const exhausted = /maximum number of heartbeats|deterministic.*timeout|maximum recursion depth/i
function locations(log: string): Site[] {
  return Array.from(log.matchAll(/^OMASubmission_\d+\.lean:(\d+):(\d+): error:/gm), (m) => [
    Number(m[1]),
    Number(m[2]),
  ])
}
// Preserve the primary verdict. Only a complete location list can drive decisions.
export function measuredSites(v: Diagnostic, extended = true) {
  if (v.probe) return v.probe.sites
  if (errorCount(v.log, extended)) return locations(v.log)
}
export function locatedDiagnostics(out: string) {
  const sites: Site[] = []
  const errors: string[] = []
  for (const line of out.trim().split('\n')) {
    const m = JSON.parse(line)
    if (m.severity !== 'error') continue
    assert(
      m.fileName === 'Helper.lean' &&
        Number.isSafeInteger(m.pos?.line) &&
        m.pos.line > 0 &&
        Number.isSafeInteger(m.pos.column) &&
        m.pos.column >= 0 &&
        typeof m.data === 'string' &&
        m.data.length &&
        !infrastructure.test(m.data),
      'Invalid Lean diagnostic',
    )
    sites.push([m.pos.line, m.pos.column])
    errors.push('Line ' + m.pos.line + ', column ' + m.pos.column + ': ' + m.data.slice(0, 1400))
  }
  assert(errors.length, 'Missing Lean diagnostic')
  return { sites, feedback: errors.join('\n').slice(0, 5800) }
}
const infrastructure =
  /failed to load|failed to import|unknown module|out of memory|stack overflow|internal error|killed|interrupted|panic/i
// Called only on official rejections. The official shell retains a 6000-character
// suffix. New plans recover partial suffixes too. Preserve the old response
// shape when replaying frozen plans. This path never grants acceptance.
export async function rejectionFeedback(
  log: string,
  probe: () => Promise<Probe>,
  recoverPartial = false,
): Promise<Diagnostic> {
  const prefix = 'does not compile\n'
  const fail = () => Error('Non-mathematical checker failure: ' + log.slice(-550))
  if (infrastructure.test(log)) throw fail()
  const clipped = log.startsWith(prefix) && Array.from(log.slice(prefix.length)).length === 6000
  if (
    (leanFailure(log) && !(clipped && recoverPartial)) ||
    /^lint: /.test(log) ||
    (log.startsWith(prefix) &&
      /maximum number of heartbeats|deterministic timeout|maximum recursion depth/i.test(log))
  )
    return { log }
  if (!clipped) throw fail()
  const raw = await probe()
  if (raw.code !== 1 || !raw.worker) throw fail()
  const { sites, feedback } = locatedDiagnostics(raw.out)
  const receipt = { worker: raw.worker, digest: sha(raw.out) }
  if (recoverPartial) {
    const visible = locations(log)
    if (visible.length)
      assert.deepEqual(sites.slice(-visible.length), visible, 'Inconsistent Lean diagnostic suffix')
    return { log, probe: { ...receipt, feedback, ...(exhausted.test(raw.out) ? {} : { sites }) } }
  }
  return { log: prefix + feedback, probe: receipt }
}

const restrictedHints: Record<Restriction, string> = {
  scope:
    'Use fully qualified names. Namespace and open commands are forbidden inside the submitted tactic body.',
  option: 'Remove set_option. The checker sets the proof limits.',
  declaration: 'Use a local have with a proof instead of declaring a theorem, lemma or definition.',
  native: 'Remove native_decide. Supply a kernel-checkable proof.',
  suggestion: 'Replace exact? or apply? with the actual proof or an explicit lemma application.',
  restricted:
    'Remove prohibited commands and metaprogramming, including trace, eval and debug calls. Return plain tactics only.',
}
export function invalidHint(issue: string, restriction?: Restriction) {
  if (issue === 'command' && restriction) return restrictedHints[restriction]
  if (issue === 'control')
    return 'The previous tactic body contained an invisible or control character. Retype with plain spaces and line breaks, no tabs, zero-width characters or direction marks.'
  if (issue === 'comment')
    return 'Remove all Lean comments, including line comments and block comments. Return tactics only.'
  return 'Return only a valid tactic body within the requested format.'
}
export function repeatedRejections(submissions: { session: string; source: string }[]) {
  const seen = new Map<string, Set<string>>()
  const repeated: number[] = []
  for (const [index, x] of submissions.entries()) {
    const history = seen.get(x.session) ?? new Set<string>()
    if (history.has(x.source)) repeated.push(index)
    history.add(x.source)
    seen.set(x.session, history)
  }
  return repeated
}

// A partial theorem has one explicit remaining assumption. Its name and type
// cannot be confused with an original solution. Preserve the exact checked
// declaration and the continuation, with separate deletion controls for both.
export function partialProof(
  t: Target,
  s: Split,
  index: number,
  source: string,
  checks: Checked[],
) {
  assert.deepEqual(splitPlan(t, s.proof, s.facts), s)
  assert(s.facts.length === 2 && (index === 0 || index === 1))
  assert(
    checks.length >= 2 &&
      checks.every((v) => v.ok && v.source === sha(source) && v.log === checks[0].log && v.worker),
  )
  assert(new Set(checks.map((v) => v.worker)).size === checks.length)
  const symbol = name(index)
  const audit = '#print axioms ' + symbol + '\n'
  assert(source.endsWith(audit))
  const head = source.slice(0, -audit.length)
  const body = head
    .slice(head.indexOf(' := by\n') + 7)
    .trimEnd()
    .split('\n')
    .map((l) => l.slice(2))
    .join('\n')
  assert.equal(helper(t, s, index, body), source)
  const other = 1 - index,
    assumption = ' (' + name(other) + ' : ' + s.facts[other] + ')'
  const rest = (extra: string) =>
    declaration(t, 'psConditional' + extra, originalType(t), s.proof) +
    '#print axioms psConditional\n'
  return {
    code: head + rest(assumption),
    deleted: importLine(t) + rest(assumption),
    missing: head + rest(''),
    symbol,
    needed: name(other),
    remaining: s.facts[other],
  }
}

// The pinned tools/check.sh names its input OMASubmission_$$.lean.
// Normalize only the process ID in a located diagnostic, never source bytes.
export function replayLog(log: string) {
  return log
    .replace(/OMA_AUDIT_[\da-f]{32}/g, 'OMA_AUDIT')
    .replace(/^OMASubmission_\d+\.lean:(?=\d+:\d+: )/gm, 'OMASubmission.lean:')
}

export function errorCount(log: string, extended = false) {
  if (extended && exhausted.test(log)) return
  const start = 'does not compile\n'
  if (!log.startsWith(start) || Array.from(log.slice(start.length)).length >= 6000) return
  const n = log.match(/^OMASubmission_\d+\.lean:\d+:\d+: error:/gm)?.length
  if (n && n === log.match(/error:/g)?.length) return n
}
