import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { oma, sha, versions } from '../../verifier/official/pins.ts'
import { byId, loadSnapshot, moduleContext } from '../official.ts'
import { features, groups } from '../forecast/targets.ts'
import { inventory, noAnswer, type Candidate } from './manifest.ts'
import { checkHistory } from './ladder-targets.ts'

// A syntactic shortlist only. Single-letter names may need reviewed definitions.
// Rehearsal must independently establish the exact type by reflexivity.
export function eligibleStatement(c: Pick<Candidate, 'statement' | 'cohort'>, difficulty: number) {
  if (c.cohort !== 'Known' || !Number.isInteger(difficulty) || difficulty < 32 || difficulty > 38)
    return
  const g = c.statement.match(/^theorem\s+[^\s:]+\s*:\s*([\s\S]+)$/u)?.[1].trim()
  if (!g || noAnswer.test(g) || !g.includes('ℕ') || !/[∀∃]|\.Infinite/.test(g) || /[ℝℤℚ]/.test(g))
    return
  const allowed =
    /^(?:Nat|Set|Prime|Infinite|Finite|Coprime|gcd|Finset|factorial|range|fun|Odd|Even|card|Icc|Fin|divisors|filter|sSup|sInf|let|if|then|else|IsSquare)$/
  if (g.match(/[A-Za-z_']{2,}/g)?.some((x) => !allowed.test(x))) return
  if (!/[∣^%*+\/∑∏]|Prime|gcd|Coprime|card|IsSquare|factorial/.test(g)) return
  return g
}

export function freshTarget() {
  const pool = inventory()
  const catalog = JSON.parse(readFileSync(oma + '/data/catalog.json', 'utf8')).problems as {
    id: string
    difficulty: number
  }[]
  const difficulties = new Map(catalog.map((x) => [x.id, x.difficulty]))
  // Use the existing deterministic development ordering. There is one binding.
  const x = pool.candidates.find((c) => eligibleStatement(c, difficulties.get(c.id)!))
  assert(x, 'No eligible development family')
  const difficulty = difficulties.get(x.id)!
  const goal = eligibleStatement(x, difficulty)!
  const m = byId(x.id)?.official
  assert(
    m &&
      !m.reference &&
      m.module === x.module &&
      m.target === 'type_of% @' + x.id &&
      m.formalConjectures === versions.formalConjectures,
  )
  const panel = [
    {
      id: x.id,
      decl: x.id,
      module: x.module,
      family: x.family,
      ...reviewedContext(x.id, goal, moduleContext(x.id)),
      difficulty,
    },
  ]
  const snapshot = [...loadSnapshot().values()]
  const family = groups(snapshot)
  const siblings = snapshot.filter((p) => family.get(p.id) === x.family)
  assert(siblings.some((p) => p.id === x.id))
  const aliases = siblings.flatMap((p) => [p.id, features(p).statementHash, p.official!.module])
  return checkHistory(pool, panel, '', undefined, aliases)
}

// Bind the first ranked assignment. Expose just the two reviewed definitions.
// Never give the writer the raw prefix or any neighbouring declaration.
export function reviewedContext(id: string, statement: string, prefix?: string) {
  assert.equal(id, 'Erdos934.erdos_934.variants.h_two')
  const defs = prefix?.match(/^(?:noncomputable )?def (?:HasFarEdges|h) [^\n]+(?:\n +[^\n]+)*/gm)
  assert(defs?.length === 2)
  const body = defs.join('\n')
  assert.equal(sha(body), '7660da157792589b227af7fe506fd201edc9903a735835047ff9e4a0ee4d08cb')
  assert.equal(statement.match(/\bh\b/g)?.length, 2)
  const goal = statement.replace(/\bh\b/g, 'Erdos934.h')
  return {
    goal,
    context:
      'Definitions in the import, inside namespace Erdos934. Use fully qualified names.\n' + body,
  }
}

export function definitionControl(module: string) {
  return (
    'import ' +
    module +
    '\n\n' +
    `theorem psContext :
    (∀ {V : Type*} (G : SimpleGraph V) (t : ℕ), Erdos934.HasFarEdges G t ↔
      ∃ u v w x : V, G.Adj u v ∧ G.Adj w x ∧
        ∀ a ∈ ({u,v} : Set V), ∀ b ∈ ({w,x} : Set V), (t : ENat) ≤ G.edist a b) ∧
    (∀ t d : ℕ, Erdos934.h t d =
      sInf {m : ℕ | ∀ (n : ℕ) (G : SimpleGraph (Fin n)),
        (∀ v, (G.neighborSet v).ncard ≤ d) → m ≤ G.edgeSet.ncard → Erdos934.HasFarEdges G t}) := by
  constructor
  · intros
    rfl
  · intros
    rfl
#print axioms psContext
`
  )
}

type Control = Pick<import('./ladder-lean.ts').Checked, 'ok' | 'log' | 'source' | 'worker' | 'used'>
type Evidence = {
  calls: number
  checks: { id: string; identity: Control; blank: Control; simple: Control }[]
  path: {
    synthetic: boolean
    definitions: Control
    reduction: Control
    example: Control
    dep: Control
    deletions: Control[]
  }
}
export function validateSelectionControls(t: Pick<Candidate, 'module' | 'id'>, e: Evidence) {
  assert(e.calls === 0 && e.checks.length === 1 && e.checks[0].id === t.id)
  const { identity, blank, simple } = e.checks[0]
  const { definitions, synthetic, reduction, example, dep, deletions } = e.path
  assert(identity.ok && !blank.ok && blank.log.includes('unsolved goals') && !simple.ok)
  assert(definitions.ok && definitions.source === sha(definitionControl(t.module)))
  assert(synthetic && reduction.ok && example.ok && dep.ok && dep.used)
  assert(
    deletions.length === 2 &&
      deletions.every(
        (d, i) => !d.ok && d.log.includes('Unknown identifier `psFact' + (i + 1) + '`'),
      ),
  )
  const workers = [identity, blank, simple, definitions, reduction, example, dep, ...deletions].map(
    (v) => v.worker,
  )
  assert(workers.every(Boolean) && new Set(workers).size === workers.length)
}
