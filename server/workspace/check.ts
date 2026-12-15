import assert from 'node:assert/strict'
import { sha, versions } from '../../verifier/official/pins.ts'
import type { Diagnostic, Verified } from '../../workspace.ts'
import { describe, type Target } from '../../theorem.ts'
import { helperDiagnostic, inspectHelper } from '../lemmas.ts'
import { contestWorker, theoremNames } from '../mathlib.ts'
import { InvalidProof, proofBody } from '../proofs.ts'
import { catalog, checks, missing, rank, shortlist, signatures } from './references.ts'
import { fitQuery, parse, proposal } from './matcher.ts'

export type Stage = (message: string) => void
type Raw = { code: number; out: string }
export type Worker = (source: string, timeout: number) => Promise<Raw>
export function render(id: Target, proof: string) {
  const target = describe(id)
  if (/ps_fit|PSFit|PS_FIT/.test(proof)) throw new InvalidProof('Use ordinary tactics only.')
  return [
    'import Mathlib',
    '',
    'theorem ' + target.symbol + ' ' + target.statement + ' := by',
    '  ' + proofBody(proof).replaceAll('\n', '\n  '),
    '',
    'example : ' + target.proposition + ' := @' + target.symbol,
    '#print axioms ' + target.symbol,
    '',
  ].join('\n')
}

export function inspect(id: Target, file: string, raw: Raw) {
  // Fail closed on malformed, incomplete, or resource-fault output. Only
  // diagnostics from the body of this specific file can drive the matcher.
  const messages = raw.out
    .trim()
    .split('\n')
    .map((row) => helperDiagnostic.parse(JSON.parse(row)))
  assert(messages.every((m) => ['information', 'warning', 'error'].includes(m.severity)))
  assert(
    !/out of memory|timed out|timeout at|maximum (?:recursion depth|heartbeats)|stack overflow|killed process|interrupted/i.test(
      raw.out,
    ),
  )
  const result = inspectHelper(file, describe(id).symbol, raw.code, raw.out)
  if (result.ok) return { ok: true as const, audit: result.receipt.audit }
  const errors = messages.filter((m) => m.severity === 'error')
  const first = errors[0]
  if (!first) return { ok: false as const, reason: 'Lean did not produce an allowed axiom audit.' }
  const { line, column } = first.pos
  const lines = file.split('\n')
  assert(
    Number.isInteger(line) &&
      line > 0 &&
      line <= lines.length &&
      Number.isInteger(column) &&
      column >= 0,
  )
  const diagnostic: Diagnostic = { line, column, message: first.data.slice(0, 4000) }
  const proof = lines.slice(3, -4).join('\n')
  const name = missing({ proof, log: first.data })
  const atError = Array.from(lines[line - 1])
    .slice(column)
    .join('')
  const reason =
    errors.length !== 1
      ? 'Lean reported several errors. Local repair needs a single unresolved reference.'
      : line < 4 || line > lines.length - 4 || !name || !atError.startsWith(name)
        ? 'Local repair only handles one unknown theorem name with a dot or underscore.'
        : undefined
  return { ok: false as const, diagnostic, name: reason ? null : name, reason }
}

// This is the only path to an export. Each call starts a fresh container.
export async function checkProof(
  id: Target,
  proof: string,
  stage: Stage,
  worker: Worker = contestWorker,
) {
  const file = render(id, proof)
  stage('Checking the full theorem · 1 of 2')
  const first = inspect(id, file, await worker(file, 240000))
  if (!first.ok) return first
  stage('Checking the full theorem · 2 of 2')
  const second = inspect(id, file, await worker(file, 240000))
  if (!second.ok || second.audit !== first.audit) throw Error('Independent recheck failed')
  const verified: Verified = {
    proof,
    file,
    sha256: sha(file),
    audit: first.audit,
    mathlib: versions.mathlib,
    checks: 2,
  }
  return { ok: true as const, verified }
}

let inventory: string[] | undefined
export async function findRepair(
  id: Target,
  proof: string,
  diagnostic: Diagnostic,
  name: string,
  stage: Stage,
  worker: Worker = contestWorker,
  inventoryTimeout = 180000,
) {
  const original = render(id, proof)
  stage('Looking up Mathlib theorems')
  inventory ??= catalog(await theoremNames(inventoryTimeout))
  const [names] = rank(inventory, [{ name, statement: describe(id).statement }])
  if (!names.length) return null
  stage('Checking candidate signatures')
  const suggestions = shortlist(names, signatures(names, await worker(checks(names), 180000)))
  if (!suggestions.length) return null
  stage('Testing references in the failing step')
  const q = fitQuery({
    original,
    symbol: describe(id).symbol,
    statement: describe(id).statement,
    proof,
    name,
    log: diagnostic.message,
    source: sha(original),
    suggestions,
  })
  return proposal(q, parse(q, await worker(q.code, 180000)))
}
