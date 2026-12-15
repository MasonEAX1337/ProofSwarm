import { z } from 'zod'
import { byId } from './official.ts'
import { proofBody, generatedSource } from './proofs.ts'
import { checkMathlib, helperWorker, helperWorkerHash } from './mathlib.ts'
import { sha, versions } from '../verifier/official/pins.ts'
import type { Problem, Run } from '../shared.ts'

export type Claim = { statement: string; proof: string; dependencies: string[] }
type Audit = { sha256: string; audit: string; worker: string; pins: typeof versions }
export type Lemma = Claim & {
  id: string
  symbol: string
  module: string
  origin: string
  receipt: Audit
}

export function directModule(target: Problem) {
  const pinned = byId(target.id)
  if (
    !pinned?.official?.module.startsWith('FormalConjectures.') ||
    JSON.stringify(pinned.official) !== JSON.stringify(target.official) ||
    pinned.goal !== target.goal
  )
    throw Error('Requires an exact pinned direct Mathlib target')
  return pinned.official.module
}
export function proposition(text: string) {
  const term = proofBody(text)
  if (
    term.length > 800 ||
    /[\n;]|:=|\b(?:by|where|let|have|show|from|in|match|fun|True|False|ps_\w*)\b/.test(term)
  )
    throw Error('Expected one plain supporting proposition')
  const stack: string[] = []
  for (const c of term) {
    const i = '([{⟨'.indexOf(c)
    if (i >= 0) stack.push(')]}⟩'[i])
    if (')]}⟩'.includes(c) && stack.pop() !== c) throw Error('Unbalanced proposition')
  }
  if (stack.length) throw Error('Unbalanced proposition')
  return term
}
export const symbolFor = (statement: string) => 'ps_' + sha(proposition(statement)).slice(0, 16)
const indent = (proof: string) =>
  proofBody(proof)
    .split('\n')
    .map((s) => '  ' + s)
    .join('\n')
const declaration = (l: Claim, kind: 'have' | 'theorem') =>
  kind +
  ' ' +
  symbolFor(l.statement) +
  ' : (' +
  proposition(l.statement) +
  ') := by\n' +
  indent(l.proof)

export function source(module: string, claim: Claim, deps: Lemma[]) {
  const name = symbolFor(claim.statement)
  const checks = claim.dependencies.map((id) => {
    const symbol = deps.find((d) => d.id === id)?.symbol
    if (!symbol) throw Error('Missing dependency')
    return (
      '  unless info.value.getUsedConstants.contains `' +
      symbol +
      ' do throwError "Unused dependency"'
    )
  })
  const inspect = checks.length
    ? [
        'run_cmd do',
        '  let some (.thmInfo info) := (← Lean.getEnv).find? `' +
          name +
          ' | throwError "Missing helper"',
        ...checks,
      ]
    : []
  return [
    'import ' + module,
    'import Lean',
    'set_option autoImplicit false',
    'set_option maxHeartbeats 4000000',
    ...deps.map((l) => declaration(l, 'theorem')),
    declaration(claim, 'theorem'),
    ...inspect,
    '#print axioms ' + name,
    '',
  ].join('\n')
}

export const helperDiagnostic = z.object({
  fileName: z.literal('Helper.lean'),
  pos: z.object({ line: z.number(), column: z.number() }),
  severity: z.string(),
  data: z.string(),
  caption: z.string().nullish(),
})
function allowed(name: string, text: string) {
  return (
    text === "'" + name + "' does not depend on any axioms" ||
    new RegExp(
      "^'" +
        name +
        "' depends on axioms: \\[(?:propext|Classical\\.choice|Quot\\.sound)(?:,\\s*(?:propext|Classical\\.choice|Quot\\.sound))*\\]$",
    ).test(text)
  )
}
export function inspectHelper(code: string, name: string, status: number, out: string) {
  const messages = out
    .split('\n')
    .filter((x) => x.trim())
    .flatMap((row) => {
      try {
        return [helperDiagnostic.parse(JSON.parse(row))]
      } catch {
        return []
      }
    })
  const errors = messages.filter((m) => m.severity === 'error')
  const reports = messages.filter(
    (m) =>
      m.pos.line === code.trimEnd().split('\n').length &&
      m.pos.column === 0 &&
      m.severity === 'information' &&
      !m.caption,
  )
  if (status === 1 && errors.length)
    return {
      ok: false as const,
      log: errors
        .map((m) => m.data)
        .join('\n')
        .slice(-4000),
    }
  if (
    status !== 0 ||
    errors.length ||
    reports.length !== 1 ||
    !code.endsWith('#print axioms ' + name + '\n')
  )
    throw Error('Missing helper audit or worker fault: ' + out.slice(-500))
  const audit = reports[0].data.trimEnd()
  if (!allowed(name, audit)) return { ok: false as const, log: audit }
  return {
    ok: true as const,
    log: audit,
    receipt: { sha256: sha(code), audit, pins: versions, worker: helperWorkerHash },
  }
}

function identify(module: string, claim: Claim) {
  return sha(JSON.stringify([versions, module, claim.statement, claim.proof, claim.dependencies]))
}

// Resolve only the requested closure. Rebuild and bind the audited source at every node.
export function closure(target: Problem, library: Lemma[], ids: string[]) {
  const module = directModule(target)
  const byKey = new Map(library.map((l) => [l.id, l]))
  const visiting = new Set<string>()
  const done = new Map<string, Lemma[]>()
  function visit(key: string): Lemma[] {
    if (visiting.has(key)) throw Error('Cyclic dependency')
    const known = done.get(key)
    if (known) return known
    const l = byKey.get(key)
    if (!l || l.module !== module || l.symbol !== symbolFor(l.statement))
      throw Error('Missing or incompatible helper')
    visiting.add(key)
    if (visiting.size > 8) throw Error('Dependency depth exceeded')
    const deps = [...new Set(l.dependencies.flatMap(visit))]
    visiting.delete(key)
    const r = l.receipt
    if (
      l.id !== identify(module, l) ||
      !allowed(l.symbol, r.audit) ||
      r.sha256 !== sha(source(module, l, deps)) ||
      r.worker !== helperWorkerHash ||
      JSON.stringify(r.pins) !== JSON.stringify(versions)
    )
      throw Error('Stale or mismatched helper receipt')
    const result = [...deps, l]
    done.set(key, result)
    return result
  }
  const result = [...new Set(ids.flatMap(visit))]
  if (result.length > 8 || new Set(result.map((l) => l.symbol)).size !== result.length)
    throw Error('Duplicate or excessive helpers')
  return result
}

export async function proveHelper(
  target: Problem,
  claim: Claim,
  library: Lemma[],
  timeout = 300000,
  observeWorker?: (name: string) => void,
) {
  const module = directModule(target)
  const clean = {
    statement: proposition(claim.statement),
    proof: proofBody(claim.proof),
    dependencies: [...claim.dependencies],
  }
  const deps = closure(target, library, clean.dependencies)
  const symbol = symbolFor(clean.statement)
  if (
    deps.length >= 8 ||
    deps.some((d) => d.symbol === symbol) ||
    new Set(clean.dependencies).size !== clean.dependencies.length
  )
    throw Error('Invalid dependency list')
  const code = source(module, clean, deps)
  const result = await helperWorker(module, code, timeout)
  observeWorker?.(result.worker)
  const inspected = inspectHelper(code, symbol, result.code, result.out)
  if (!inspected.ok) return inspected
  const lemma: Lemma = {
    ...clean,
    module,
    symbol,
    origin: target.id,
    id: identify(module, clean),
    receipt: inspected.receipt,
  }
  return { ...inspected, lemma }
}

// Delete the dependent subtree as well. A dead child referencing its parent
// must not manufacture a missing-name diagnostic and earn reuse credit.
export function omittedClosure(helpers: Lemma[], omit?: string) {
  const removed = new Set<string>()
  for (const h of helpers)
    if (h.id === omit || h.dependencies.some((k) => removed.has(k))) removed.add(h.id)
  return removed
}

// The upstream wrapper applies its size limits to the complete tactic block,
// including every inlined helper. Keep that same limit at proposal time.
export function combinedTactic(helpers: Lemma[], proof: string) {
  return proofBody([...helpers.map((h) => declaration(h, 'have')), proofBody(proof)].join('\n'))
}

export function compose(run: Run, library: Lemma[], ids: string[], proof: string, omit?: string) {
  const helpers = closure(run.target, library, ids)
  const removed = omittedClosure(helpers, omit)
  const tactic = combinedTactic(
    helpers.filter((h) => !removed.has(h.id)),
    proof,
  )
  return generatedSource(run, {
    index: 1,
    stage: 'goal',
    branch: 0,
    state: 'active',
    started: 0,
    tactic,
  })
}

export function deletionEvidence(
  ordered: Lemma[],
  id: string,
  reduced: string,
  control: { ok: boolean; log: string },
) {
  const omitted = omittedClosure(ordered, id)
  const names = ordered.filter((h) => omitted.has(h.id)).map((h) => h.symbol)
  return {
    id,
    omitted: [...omitted],
    sha256: sha(reduced),
    log: control.log,
    ok: control.ok,
    required:
      !control.ok &&
      control.log
        .split('\n')
        .some(
          (line) =>
            /unknown (identifier|constant)/i.test(line) &&
            names.some((name) => line.includes(name)),
        ),
  }
}

// Credit reuse only if the full certificate passes and deleting a helper yields
// an explicit missing-name error from the very same upstream checker.
export async function synthesize(
  run: Run,
  library: Lemma[],
  ids: string[],
  proof: string,
  timeout = 300000,
  deadline = Infinity,
) {
  const code = compose(run, library, ids, proof)
  const result = await checkMathlib(run.target, code, timeout)
  const ablations = []
  const ordered = closure(run.target, library, ids)
  if (result.ok)
    for (const l of ordered) {
      const reduced = compose(run, library, ids, proof, l.id)
      const remaining = Math.min(timeout, deadline - Date.now())
      if (remaining <= 0) throw Error('Deletion control deadline reached')
      const control = await checkMathlib(run.target, reduced, remaining)
      ablations.push(deletionEvidence(ordered, l.id, reduced, control))
    }
  return { ...result, code, ablations }
}
