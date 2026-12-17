// A failed tactic is a search trigger, never evidence that a goal is false.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sha } from '../../verifier/official/pins.ts'
import { declaration, importLine, type Target } from './assembly.ts'
import type { Checked, Query } from './ladder-lean.ts'
import {
  claim,
  findWitness,
  instance,
  validateBranch,
  type Branch,
  type Witness,
} from './counterexample-search.ts'

export { findWitness, type Branch }
const instrumentation =
  'import Lean\n' +
  readFileSync(new URL('../../benchmarks/campaign/counterexample.lean', import.meta.url), 'utf8') +
  '\n'
const offset = instrumentation.split('\n').length - 1
const command = 'ps_snapshot; '
const exhausted = /maximum number of heartbeats|deterministic.*timeout|maximum recursion depth/i

export function probe(t: Target, code: string, v: Checked): Query | null {
  if (
    v.ok ||
    v.source !== sha(code) ||
    !code.startsWith(importLine(t)) ||
    code.includes('ps_snapshot')
  )
    return null
  const log = v.feedback ?? v.probe?.feedback ?? v.log
  if (exhausted.test(log + v.log) || (v.probe && !v.probe.sites)) return null
  const lines = code.split('\n')
  const sites = Array.from(
    log.matchAll(
      /^(?:Line (\d+), column (\d+):|OMASubmission_\d+\.lean:(\d+):(\d+): error:) omega could not prove the goal:/gm,
    ),
  )
  if (!sites.length || sites.length > 4) return null
  for (const m of sites) {
    const i = Number(m[1] ?? m[3]) - 1,
      col = Number(m[2] ?? m[4])
    const l = lines[i]
    if (!l || !/^ +omega$/.test(l) || l.indexOf('omega') !== col) return null
    lines[i] = l.replace('omega', command + 'omega')
  }
  return {
    id: t.id,
    kind: 'snapshot',
    code: lines.join('\n').replace(importLine(t), importLine(t) + instrumentation),
  }
}

// Reconcile each branch with both the inserted command and the shifted error.
// The instrumented source must still fail. Never accept a snapshot as a proof.
export function snapshots(code: string, status: number, out: string): Branch[] {
  assert(status === 1 && code.includes(instrumentation), 'Missing diagnostic failure')
  const messages = out
    .trim()
    .split('\n')
    .map((row) => JSON.parse(row))
  const lines = code.split('\n')
  const errors = messages.filter((m) => m.severity === 'error')
  if (errors.some((m) => exhausted.test(m.data))) return []
  const sites = lines.flatMap((line, i) => (line.trim() === command + 'omega' ? [i + 1] : []))
  if (!sites.length || sites.length > 4 || errors.length !== sites.length) return []
  const branches: Branch[] = []
  for (const line of sites) {
    const col = lines[line - 1].indexOf(command)
    const at = messages.filter((m) => m.fileName === 'Helper.lean' && m.pos?.line === line)
    const info = at.filter((m) => m.severity === 'information' && m.pos.column === col)
    if (
      info.length !== 1 ||
      !at.some(
        (m) =>
          m.severity === 'error' &&
          m.pos.column === col + command.length &&
          m.data.startsWith('omega could not prove the goal:'),
      )
    )
      return []
    if (!info[0].data.startsWith('PS_SNAPSHOT ')) continue
    const { vars, premises, goal } = JSON.parse(info[0].data.slice('PS_SNAPSHOT '.length))
    const b = { line: line - offset, vars, premises, goal }
    try {
      validateBranch(b)
    } catch {
      continue
    }
    branches.push(b)
  }
  return branches
}

export function certificate(t: Target, witnesses: Witness[]) {
  assert(witnesses.length >= 1 && witnesses.length <= 4)
  const statement = witnesses.map(instance).join(' ∧ ')
  return (
    importLine(t) +
    declaration(t, 'psCounterexamples', statement, 'decide') +
    '#print axioms psCounterexamples\n'
  )
}
export function redirect(t: Target, witnesses: Witness[], a: Checked, b: Checked) {
  const source = sha(certificate(t, witnesses))
  assert(
    a.ok &&
      b.ok &&
      a.worker &&
      b.worker &&
      a.worker !== b.worker &&
      a.source === source &&
      b.source === source &&
      a.log === b.log,
    'Counterexample confirmation failed',
  )
  const primes = witnesses.some(
    ({ branch }) => branch.premises.filter((e) => Array.isArray(e) && e[0] === 'prime').length >= 2,
  )
  return [
    'Change strategy. Lean checked the following assignments twice. Each satisfies the local hypotheses and falsifies the indicated goal.',
    ...witnesses.map(
      ({ branch, values }) =>
        'Line ' +
        branch.line +
        ' — ' +
        branch.vars.map((v, i) => v + '=' + values[i]).join(', ') +
        (branch.goal === 'False'
          ? ' satisfies every premise. A contradiction does not follow.'
          : ' falsifies ' + claim(branch) + '.'),
    ),
    'Do not retry the same inference with another tactic or assert the case is impossible. The original theorem remains undecided.',
    primes
      ? 'These prime choices are allowed by your bounds. Use a proved stronger interval result or a different construction to select witnesses. First check that your new bounds exclude each example.'
      : 'Prove a stronger invariant from earlier hypotheses or change the construction. Check that it excludes each example before proceeding.',
  ].join('\n')
}
export async function diagnose(
  t: Target,
  q: Query,
  check: (q: Query, fresh: boolean) => Promise<Checked>,
) {
  assert(q.kind === 'snapshot' && t.id === q.id)
  const v = await check(q, false)
  assert(!v.ok && v.source === sha(q.code) && v.worker && v.branches)
  const branches = v.branches
  const searches = branches.map((b) => ({ line: b.line, ...findWitness(b) }))
  const witnesses = searches.flatMap((r, i) =>
    r.status === 'found' ? [{ branch: branches[i], values: r.values }] : [],
  )
  if (!witnesses.length) return { action: 'abstain', searches } as const
  const proof: Query = { id: t.id, kind: 'helper', code: certificate(t, witnesses) }
  const first = await check(proof, false)
  if (!first.ok) return { action: 'unconfirmed', searches } as const
  const second = await check(proof, true)
  const feedback = redirect(t, witnesses, first, second)
  return { action: 'redirect', searches, certificate: first.source, feedback } as const
}
