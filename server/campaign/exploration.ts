import assert from 'node:assert/strict'
import { sha } from '../../verifier/official/pins.ts'
import {
  declaration,
  importLine,
  splitPlan,
  conditional,
  type Split,
  type Target,
} from './assembly.ts'
import { qualifyGap } from './late-handoff.ts'
import { query, type Query, type Checked } from './ladder-lean.ts'
export type Construction = { kind: 'counting' | 'factor'; split: Split; bridge: string }
// Match the exact closed window, including strict endpoints and binder uses.
// Only small positive numeric coefficients enter the generated templates.
function interval(task: string) {
  const m =
    /^∀ ([A-Za-z]\w*) : ℕ, ∃ ([A-Za-z]\w*) ([A-Za-z]\w*) : ℕ, Nat\.Prime \2 ∧ Nat\.Prime \3 ∧ \1 < \2 ∧ (\d{1,3}) \* \2 < (\d{1,3}) \* \3 ∧ \3 < (\d{1,3}) \* \2$/.exec(
      task.trim().replace(/\s+/g, ' '),
    )
  if (!m || new Set(m.slice(1, 4)).size !== 3) return
  const [a, b, c] = m.slice(4).map(Number)
  if (!b || a <= b || a >= b * c) return
  return { a, b, c }
}

function reduceWindow(
  t: Target,
  parent: Split,
  kind: Construction['kind'],
  fact: string,
  bridge: string,
): Construction | null {
  const proof =
    'have psWindow : ' +
    parent.facts[0] +
    ' := by\n  ' +
    bridge.replaceAll('\n', '\n  ') +
    '\n' +
    parent.proof.replace(/\bpsFact1\b/g, 'psWindow')
  const split = splitPlan(t, proof, [fact])
  return split ? { kind, split, bridge } : null
}

const extractLower = `simp only [← Nat.primesLE_card_eq_primeCounting] at hc
obtain ⟨p, hp, hout⟩ := Finset.exists_mem_notMem_of_card_lt_card hc
have pp := Nat.prime_of_mem_primesLE hp
have hi := Nat.le_of_mem_primesLE hp
simp only [Nat.mem_primesLE, pp, and_true, true_and] at hout
exact ⟨p, q, pp, hprime, by omega, by omega, by omega⟩`

// Only the upper witness has to be prime and unbounded. Prove the
// relationship to both the old assumption and the closed assignment.
export function countingReduction(t: Target, parent: Split) {
  const previous = alternatives(t, parent).find((r) => r.kind === 'counting')
  if (!previous) return null
  const task = parent.facts[0]
  const { a, b, c } = interval(task)!
  const fact = `∀ B : ℕ, ∃ q : ℕ, Nat.Prime q ∧ B < q ∧ Nat.primeCounting (q / ${c}) < Nat.primeCounting ((${b} * q - 1) / ${a})`
  const bridge = `intro B
obtain ⟨q, hprime, hq, hc⟩ := psFact1 (${c} * B)
${extractLower}`
  const route = reduceWindow(t, parent, 'counting', fact, bridge)
  if (!route) return null
  const statement = `((${previous.split.facts[0]}) → (${fact})) ∧ ((${fact}) ↔ (${task}))`
  const body = `constructor
· rintro ⟨N,h⟩ B
  obtain ⟨q,hq,pq⟩ := Nat.exists_infinite_primes (B + N + 1)
  exact ⟨q,pq,by omega,h q (by omega)⟩
constructor
· intro psFact1
  ${bridge.replaceAll('\n', '\n  ')}
intro h B
obtain ⟨p,q,pp,pq,hp,hl,hu⟩ := h B
refine ⟨q,pq,by omega,?_⟩
simp only [← Nat.primesLE_card_eq_primeCounting]
apply Finset.card_lt_card
constructor
· intro n hn
  simp only [Nat.mem_primesLE] at hn ⊢
  exact ⟨by omega,hn.2⟩
intro sub
have hm : p ∈ Nat.primesLE ((${b} * q - 1) / ${a}) := by
  rw [Nat.mem_primesLE]
  exact ⟨by omega,pp⟩
have := Nat.le_of_mem_primesLE (sub hm)
omega`
  const control =
    importLine(t) +
    declaration(t, 'psCountingControl', statement, body) +
    '#print axioms psCountingControl\n'
  return { ...route, control, window: { a, b, c } }
}

export function alternatives(t: Target, parent: Split): Construction[] {
  assert.deepEqual(splitPlan(t, parent.proof, parent.facts), parent)
  const task = parent.facts[0],
    window = interval(task)
  if (parent.facts.length !== 1 || !window || parent.proof.includes('psWindow')) return []
  const { a, b, c } = window
  const routes: Construction[] = []
  function add(kind: Construction['kind'], fact: string, body: string) {
    const route = reduceWindow(t, parent, kind, fact, body)
    if (route) routes.push(route)
  }
  // Fix the upper prime first. A jump of the counting function yields a
  // lower witness in the inverse interval, with the strict endpoint rounded down.
  add(
    'counting',
    `∃ N : ℕ, ∀ n : ℕ, N ≤ n → Nat.primeCounting (n / ${c}) < Nat.primeCounting ((${b} * n - 1) / ${a})`,
    `intro B
obtain ⟨N, h⟩ := psFact1
obtain ⟨q, hq, hprime⟩ := Nat.exists_infinite_primes (${c} * B + N + 1)
have hc := h q (by omega)
${extractLower}`,
  )
  // A prime divisor of a binomial coefficient missing from the smaller
  // factorial must be above its cutoff and divide the larger factorial.
  add(
    'factor',
    `∃ N : ℕ, ∀ n : ℕ, N ≤ n → ∃ q : ℕ, Nat.Prime q ∧ q ∣ Nat.choose (${c} * n) n ∧ ¬ q ∣ Nat.factorial (${a} * n / ${b})`,
    `intro B
obtain ⟨N, h⟩ := psFact1
obtain ⟨p, hp, pp⟩ := Nat.exists_infinite_primes (B + N + 2)
obtain ⟨q, pq, hd, hn⟩ := h p (by omega)
have hf : q ∣ Nat.factorial (${c} * p) := by
  rw [← Nat.choose_mul_factorial_mul_factorial (show p ≤ ${c} * p by omega)]
  exact dvd_mul_of_dvd_left (dvd_mul_of_dvd_left hd _) _
have hi := pq.dvd_factorial.mp hf
have lo : ¬ q ≤ ${a} * p / ${b} := fun hq => hn (pq.dvd_factorial.mpr hq)
have ne : q ≠ ${c} * p := by
  intro he
  have pd : p ∣ q := by
    rw [he]
    exact Nat.dvd_mul_left _ _
  have := (Nat.dvd_prime pq).mp pd
  omega
exact ⟨p, q, pp, pq, by omega, by omega, by omega⟩`,
  )
  return routes
}

export function remember(
  history: Map<string, string>,
  scope: string,
  source: string,
  keys: string[],
) {
  const repeats = []
  for (const key of new Set(keys)) {
    const id = JSON.stringify([scope, key])
    const parent = history.get(id)
    if (parent && source !== parent) repeats.push({ key, parent })
    else if (!parent) history.set(id, source)
  }
  return repeats
}

// The alternative must close the original conditional, fail both deletion
// controls, use the new binder and replay in a distinct worker.
export async function verifyConstruction(
  t: Target,
  route: Construction,
  check: (q: Query, fresh: boolean) => Promise<Checked>,
) {
  const code = conditional(t, route.split)
  const workers = new Set<string>()
  const evidence: Checked[] = []
  const verify = async (q: Query, fresh = false) => {
    const v = await check(q, fresh)
    assert(v.source === sha(q.code) && v.worker && !workers.has(v.worker))
    workers.add(v.worker)
    evidence.push(v)
    return v
  }
  if (!(await qualifyGap(t, route.split, verify))) return null
  const second = await verify(query(t, code, 'helper'), true)
  assert(second.ok && second.log === evidence[0].log, 'Construction replay mismatch')
  return {
    kind: route.kind,
    source: second.source,
    prerequisite: route.split.facts[0],
    feedback: [
      'Change the witness construction. The previous choice pattern has already failed.',
      'Lean checked a conditional reduction twice. Its missing premise is unproved. Prove it before using the argument below, or supply a different construction.',
      route.split.facts[0],
      'The following tactics use hPrerequisite as a local name for that premise. Supply a self-contained proof with no external assumptions.',
      route.bridge.replace(/\bpsFact1\b/g, 'hPrerequisite'),
    ].join('\n'),
  }
}
