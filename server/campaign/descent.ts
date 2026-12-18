import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import { declaration, importLine, splitPlan, type Target } from './assembly.ts'
import { query, type Query, type Checked } from './ladder-lean.ts'
import { qualifyFacts } from './paired-gaps.ts'
import { hash } from './manifest.ts'
import { decide, type observe } from './pivot.ts'

type Method = 'descent' | 'extension'
type Attempt = ReturnType<typeof observe>
const boundary = 'first | rfl | (simp <;> omega) | omega'

// Move the entire remainder of the quantifier into a predicate. In particular
// a bound on the index remains inside the predicate, even for the zero case.
function predicate(t: Target) {
  const g = t.goal.trim().replace(/\s+/gu, ' ')
  if (/\bps[A-Z]/.test(g)) return null
  const m = g.match(/^∀ ([\p{L}][\p{L}\p{N}_']*) : ℕ, (.+)$/u)
  if (!m) return null
  return '(fun ' + m[1] + ' : ℕ => ' + m[2] + ')'
}
export function generalize(t: Target, method: Method, base: boolean) {
  const p = predicate(t)
  if (!p) return null
  const zero = base ? boundary : 'exact psFact1'
  const step = base ? 'psFact1' : 'psFact2'
  const prefix = '∀ psP : ℕ → Prop, psP = ' + p + ' → ∀ psK : ℕ, '
  const down = method === 'descent'
  const fact =
    prefix +
    (down ? '0 < psK → ¬ psP psK → ∃ psM : ℕ, psM < psK ∧ ¬ psP psM' : 'psP psK → psP (psK + 1)')
  const proof = down
    ? [
        'classical',
        'intro psN',
        'refine Nat.strong_induction_on psN ?_',
        'intro psK psIH',
        'by_cases psZero : psK = 0',
        '· subst psK',
        '  ' + zero,
        '· by_contra psBad',
        '  obtain ⟨psM, psLt, psSmaller⟩ := ' +
          step +
          ' _ rfl psK (Nat.pos_of_ne_zero psZero) psBad',
        '  exact psSmaller (psIH psM psLt)',
      ]
    : [
        'classical',
        'intro psN',
        'induction psN with',
        '| zero => ' + zero,
        '| succ psK psIH => exact ' + step + ' _ rfl psK psIH',
      ]
  return splitPlan(t, proof.join('\n'), base ? [fact] : [p + ' 0', fact])
}

// Offline qualification. Deduplicate workers across the boundary check and
// the full set of dependency controls. A failed base becomes an obligation.
export async function recoverStructure(
  t: Target,
  attempts: Attempt[],
  check: (q: Query) => Promise<Checked>,
) {
  assert(
    attempts.every((x) => x.target === hash(t)),
    'Attempt target mismatch',
  )
  if (attempts.length < 2 || decide(attempts, false).action !== 'switch') return null
  const methods: Method[] = attempts.some((a) => a.methods.includes('extremal'))
    ? ['extension', 'descent']
    : ['descent', 'extension']
  const initial = generalize(t, methods[0], false)
  if (!initial) return null
  const seen = new Set<string>()
  const verify = async (q: Query) => {
    const v = await check(q)
    assert.equal(v.source, sha(q.code))
    assert(v.worker && !seen.has(v.worker))
    seen.add(v.worker)
    return v
  }
  const code =
    importLine(t) +
    'open scoped Classical\n\nset_option autoImplicit false in\n' +
    declaration(t, 'psBoundary', initial.facts[0], boundary) +
    '#print axioms psBoundary\n'
  const v = await verify(query(t, code, 'helper'))
  const base = v.ok
  for (const method of methods) {
    const split = generalize(t, method, base)
    if (!split) continue
    if (await qualifyFacts(t, split, verify, true, true)) return { method, base, split }
  }
  return null
}
