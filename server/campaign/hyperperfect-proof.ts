// Proof compiler for the two-hyperperfect characterization. Only numbers and
// prime certificates vary. No source text from a submission enters a tactic.
import assert from 'node:assert/strict'
import type { Certificate } from './candidate-recovery.ts'

// Prove the modular exponentiation recurrence once, then use Mathlib's
// Lucas criterion. The kernel checks the closed computations for each node.
const lucas = `let mp := fun (m a : ℕ) => Nat.rec (motive := fun _ => ℕ → ℕ) (fun _ => 1) (fun _ f e => (f (e/2)^2 * a^(e%2)) % m)
have hmp : ∀ m a k e : ℕ, e < 2^k → (Nat.cast (mp m a k e) : ZMod m) = (Nat.cast a : ZMod m)^e := by
  intro m a k
  induction k with
  | zero =>
    intro e he
    have h0 : e = 0 := by omega
    rw [h0,pow_zero]
    exact Nat.cast_one (R := ZMod m)
  | succ k ih =>
    intro e he
    rw [pow_succ] at he
    change ((Nat.cast ((mp m a k (e/2)^2 * a^(e%2)) % m : ℕ)) : ZMod m) = _
    rw [ZMod.natCast_mod, Nat.cast_mul, Nat.cast_pow, Nat.cast_pow, ih _ (by omega), ← pow_mul, ← pow_add, show e/2*2+e%2=e by omega]
have hd : ∀ (q : ℕ) (l : List ℕ), q.Prime → (∀ x ∈ l, x.Prime) → q ∣ l.prod → q ∈ l := by
  intro q l hq
  induction l with
  | nil =>
    intro _ h
    rw [List.prod_nil] at h
    exact False.elim (hq.not_dvd_one h)
  | cons x l ih =>
    intro hl h
    rw [List.prod_cons] at h
    rcases hq.dvd_mul.mp h with hx | ht
    · have he := (Nat.dvd_prime (hl x (by simp))).mp hx
      exact List.mem_cons.mpr (Or.inl (he.resolve_left hq.ne_one))
    · exact List.mem_cons.mpr (Or.inr (ih (fun y hy => hl y (List.mem_cons_of_mem x hy)) ht))
have cert : ∀ (m a k : ℕ) (l : List ℕ), m-1 < 2^k → m-1 = l.prod → (∀ x ∈ l, x.Prime) → mp m a k (m-1) = 1 → l.all (fun x => decide (mp m a k ((m-1)/x) % m ≠ 1 % m)) = true → m.Prime := by
  intro m a k l hk hl hpr ham hlist
  apply lucas_primality m (Nat.cast a : ZMod m)
  · rw [← hmp m a k _ hk, ham, Nat.cast_one]
  · intro q hq hqd
    rw [hl] at hqd
    have hmem := hd q l hq hpr hqd
    have hn := (List.all_eq_true.mp hlist) q hmem
    rw [← hmp m a k _ (lt_of_le_of_lt (Nat.div_le_self _ _) hk)]
    intro h
    have he := (ZMod.natCast_eq_natCast_iff' (mp m a k ((m-1)/q)) 1 m).mp (by simpa only [Nat.cast_one] using h)
    exact (of_decide_eq_true hn) he`

export function primeProof(bases: string[], tree: Certificate[]) {
  const lines = tree.length ? [lucas] : []
  const all = new Set([...bases, ...tree.flatMap((c) => c.factors)])
  for (const p of all)
    if (BigInt(p) < 1000n) lines.push(`have hp${p} : Nat.Prime ${p} := by norm_num`)
  for (const { p, a, factors } of tree) {
    const bits = BigInt(p).toString(2).length
    lines.push(`have hp${p} : Nat.Prime ${p} := by
  apply cert ${p} ${a} ${bits} [${factors.join(', ')}]
  · decide
  · decide
  · intro x hx
    simp only [List.mem_cons, List.not_mem_nil, or_false] at hx
    rcases hx with ${factors.map(() => 'rfl').join(' | ')}
${factors.map((q) => '    · exact hp' + q).join('\n')}
  · unfold mp
    decide +kernel
  · unfold mp
    decide +kernel`)
  }
  return lines.join('\n')
}

export function hyperperfectBody(factors: [string, number][], tree: Certificate[]) {
  const i = factors[0][0] === '3' ? 1 : 0
  assert(factors.length >= i + 2)
  const lines = [
    primeProof(['3', ...factors.map(([p]) => p)], tree),
    `have hproper : ∀ x s : ℕ, 1 < x → 2*(s+x)=3*x+1 → x = 1+2*(s-1) := by
  intro x s hx hs
  omega
have cop : ∀ x y : ℕ, x.Prime → y.Prime → x < y → x.Coprime y := fun x y hx hy hlt => (Nat.coprime_primes hx hy).mpr hlt.ne
have hsum : ∀ x : ℕ, x.Prime → (∑ j ∈ x.divisors, j) = 1+x := by
  intro x hx
  have hn : 1 ∉ ({x} : Finset ℕ) := by
    simp only [Finset.mem_singleton]
    exact hx.ne_one.symm
  rw [hx.divisors, Finset.sum_insert hn, Finset.sum_singleton]`,
  ]
  const powers: string[] = [],
    sums: string[] = [],
    split: string[] = []
  for (const [j, [x, e]] of factors.entries()) {
    const p = 'p' + j,
      term = e === 1 ? p : p + '^' + e
    lines.push(`let ${p} : ℕ := ${x}
have prime${j} : ${p}.Prime := hp${x}`)
    if (e === 1) sums.push('hsum ' + p + ' prime' + j)
    else {
      const base = BigInt(x)
      const sum = (base ** BigInt(e + 1) - 1n) / (base - 1n)
      lines.push(`have sum${j} : (∑ d ∈ (${term}).divisors, d) = ${sum} := by
  have h : ${base - 1n} * (∑ d ∈ (${term}).divisors, d) + 1 = ${p}^${e + 1} := by
    rw [Nat.sum_divisors_prime_pow prime${j}, mul_comm]
    exact geom_sum_mul_add (${base - 1n}:ℕ) ${e + 1}
  exact Nat.eq_of_mul_eq_mul_left (by decide : 0 < ${base - 1n}) (Nat.add_right_cancel (h.trans (by decide : ${p}^${e + 1} = ${base - 1n} * ${sum} + 1)))`)
      sums.push('sum' + j)
    }
    if (j > 0) {
      // Build coprimality of the entire prefix with this prime power.
      const pair = powers
        .map((_, k) => {
          const h = `(cop p${k} ${p} prime${k} prime${j} (by decide))`
          return factors[k][1] === 1 ? h : `(${h}.pow_left ${factors[k][1]})`
        })
        .reduce((a, b) => '(' + a + '.mul_left ' + b + ')')
      lines.push(`have c${j} := ${pair}` + (e === 1 ? '' : '.pow_right ' + e))
      split.unshift('c' + j + '.sum_divisors_mul')
    }
    powers.push(term)
  }
  // Any two distinct primes above three contradict the single allowed prime.
  lines.push(`let n : ℕ := ${powers.join('*')}
have hn : 1 < n := by decide
have ht : 2*(∑ d ∈ n.divisors, d) = 3*n+1 := by
  unfold n
  rw [${[...split, ...sums].join(', ')}]
  decide
have hh : HyperperfectNumber.IsHyperperfect 2 n := by
  rw [Nat.sum_divisors_eq_sum_properDivisors_add_self] at ht
  exact ⟨by decide,hn,hproper n _ hn ht⟩
intro hall
obtain ⟨m,_,hprime,he⟩ := hall n hh
have restrictPrime : ∀ x : ℕ, x.Prime → 3 < x → x ∣ n → x = 3^(m+1)-2 := by
  intro x hx hx3 hdiv
  rw [he] at hdiv
  rcases hx.dvd_mul.mp hdiv with hx0|hx1
  · have heq := (Nat.prime_dvd_prime_iff_eq hx hp3).mp (hx.dvd_of_dvd_pow hx0)
    exact False.elim (hx3.ne heq.symm)
  · exact (Nat.prime_dvd_prime_iff_eq hx hprime).mp hx1
have hleft := restrictPrime p${i} prime${i} (by decide) (by decide)
have hright := restrictPrime p${i + 1} prime${i + 1} (by decide) (by decide)
exact (show p${i} ≠ p${i + 1} by decide) (hleft.trans hright.symm)`)
  return lines.join('\n')
}
