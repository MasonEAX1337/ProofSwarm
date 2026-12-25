import FormalConjectures.ErdosProblems.«1142»

-- Directly check blocks of 128 multipliers in the four smaller bands.
set_option maxHeartbeats 4000000 in
theorem smallBandWitness : ∀ d lo hi : ℕ, (d, lo, hi) ∈ ([(15, 8, 69), (165, 7, 24), (2145, 2, 122), (40755, 7, 6586)] : List (ℕ × ℕ × ℕ)) → ∀ t : Fin (hi + 1), lo ≤ t.val → t.val % 2 = 1 → ∃ k : Fin 44, ∃ p : Fin 200, 0 < k.val ∧ 1 < p.val ∧ 2 ^ k.val + p.val < d * t.val ∧ (d * t.val - 2 ^ k.val) % p.val = 0 := by
  classical
  let ps : List ℕ := [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113, 127, 131, 137, 139, 149, 151, 157, 163, 167, 173, 179, 181, 191, 193, 197, 199]
  have hpbound : ∀ j : Fin ps.length, ps.get j < 200 := by decide
  have hc : ∀ d lo hi : ℕ, (d, lo, hi) ∈ ([(15, 8, 69), (165, 7, 24), (2145, 2, 122), (40755, 7, 6586)] : List (ℕ × ℕ × ℕ)) → ∀ q : Fin 52, ∀ r : Fin 128, lo ≤ 128 * q.val + r.val → 128 * q.val + r.val ≤ hi → (128 * q.val + r.val) % 2 = 1 → ∃ k : Fin 19, ∃ j : Fin ps.length, 0 < k.val ∧ 1 < ps.get j ∧ 2 ^ k.val + ps.get j < d * (128 * q.val + r.val) ∧ (d * (128 * q.val + r.val) - 2 ^ k.val) % ps.get j = 0 := by
    intro d lo hi hm q
    simp only [List.mem_cons, List.not_mem_nil, or_false, Prod.mk.injEq] at hm
    rcases hm with ⟨rfl, rfl, rfl⟩ | ⟨rfl, rfl, rfl⟩ | ⟨rfl, rfl, rfl⟩ | ⟨rfl, rfl, rfl⟩
    all_goals fin_cases q <;> decide +kernel
  intro d lo hi hm t hlo hodd
  have hhi : hi ≤ 6586 := by
    simp only [List.mem_cons, List.not_mem_nil, or_false, Prod.mk.injEq] at hm
    rcases hm with ⟨rfl, rfl, rfl⟩ | ⟨rfl, rfl, rfl⟩ | ⟨rfl, rfl, rfl⟩ | ⟨rfl, rfl, rfl⟩ <;> omega
  have ht := t.isLt
  have hq : t.val / 128 < 52 := by omega
  have hr : t.val % 128 < 128 := Nat.mod_lt _ (by norm_num)
  have he : 128 * (t.val / 128) + t.val % 128 = t.val := by omega
  have hw := hc d lo hi hm ⟨t.val / 128, hq⟩ ⟨t.val % 128, hr⟩
  change lo ≤ 128 * (t.val / 128) + t.val % 128 → 128 * (t.val / 128) + t.val % 128 ≤ hi → (128 * (t.val / 128) + t.val % 128) % 2 = 1 → ∃ k : Fin 19, ∃ j : Fin ps.length, 0 < k.val ∧ 1 < ps.get j ∧ 2 ^ k.val + ps.get j < d * (128 * (t.val / 128) + t.val % 128) ∧ (d * (128 * (t.val / 128) + t.val % 128) - 2 ^ k.val) % ps.get j = 0 at hw
  rw [he] at hw
  obtain ⟨k, j, hk, hp, hlt, hmod⟩ := hw hlo (by omega) hodd
  refine ⟨⟨k.val, by have h := k.isLt; omega⟩, ⟨ps.get j, hpbound j⟩, hk, hp, hlt, hmod⟩
-- Validate the mask entries, prove the scan specification and cover the two large bands.
set_option maxHeartbeats 4000000 in
theorem largeBandWitness : ∀ d lo hi : ℕ, (d, lo, hi) ∈ ([(1181895, 228, 58143), (43730115, 1572, 402289)] : List (ℕ × ℕ × ℕ)) → ∀ t : Fin (hi + 1), lo ≤ t.val → t.val % 2 = 1 → ∃ k : Fin 44, ∃ p : Fin 200, 0 < k.val ∧ 1 < p.val ∧ 2 ^ k.val + p.val < d * t.val ∧ (d * t.val - 2 ^ k.val) % p.val = 0 := by
  classical
  have hdvd : ∀ a b d : ℕ, b ≤ a → a % d = b % d → d ∣ a - b := by
    intro a b d hab hm
    have hmz : (a : ℤ) % (d : ℤ) = (b : ℤ) % (d : ℤ) := by exact_mod_cast hm
    have hz : ((a : ℤ) - (b : ℤ)) % (d : ℤ) = 0 := by
      rw [Int.sub_emod, hmz, sub_self, Int.zero_emod]
    have hd : (d : ℤ) ∣ ((a - b : ℕ) : ℤ) := by
      rw [Nat.cast_sub hab]
      exact Int.dvd_of_emod_eq_zero hz
    exact_mod_cast hd
  have hand : ∀ x y : Bool, (x && y) = true → x = true ∧ y = true := by decide
  let scan : (ℕ → Bool) → ℕ → ℕ → Bool := fun f depth => Nat.rec f (fun d rec a => rec a && rec (a + 2 ^ d)) depth
  have hspec : ∀ f d a, scan f d a = true → ∀ i, a ≤ i → i < a + 2 ^ d → f i = true := by
    intro f d
    induction d with
    | zero =>
      intro a h i hlo hhi
      have hi : i = a := by
        simp only [pow_zero] at hhi
        omega
      subst i
      exact h
    | succ d ih =>
      intro a h i hlo hhi
      change (scan f d a && scan f d (a + 2 ^ d)) = true at h
      obtain ⟨hleft, hright⟩ := hand _ _ h
      by_cases hc : i < a + 2 ^ d
      · exact ih a hleft i hlo hc
      · apply ih (a + 2 ^ d) hright i (by omega)
        rw [pow_succ] at hhi
        omega
  have hextract : ∀ (table : List (ℕ × ℕ)) (K n : ℕ), (∀ a ∈ table, 1 < a.1 ∧ a.1 < 200) → (∀ a ∈ table, ∀ r : Fin a.1, a.2.testBit r.val = true → ∃ k : Fin (K + 1), 0 < k.val ∧ 2 ^ k.val % a.1 = r.val) → K < 44 → 2 ^ K + 200 < n → table.any (fun a => a.2.testBit (n % a.1)) = true → ∃ k : Fin 44, ∃ p : Fin 200, 0 < k.val ∧ 1 < p.val ∧ 2 ^ k.val + p.val < n ∧ (n - 2 ^ k.val) % p.val = 0 := by
    intro table K n hranges hmasks hK hn hbad
    obtain ⟨a, ha, hbit⟩ := List.any_eq_true.mp hbad
    have hp := hranges a ha
    obtain ⟨k, hk, heq⟩ := hmasks a ha ⟨n % a.1, Nat.mod_lt _ (by omega)⟩ hbit
    have hpow : 2 ^ k.val ≤ 2 ^ K := by gcongr <;> omega
    have hlt : 2 ^ k.val + a.1 < n := by omega
    refine ⟨⟨k.val, by omega⟩, ⟨a.1, hp.2⟩, hk, hp.1, hlt, ?_⟩
    exact Nat.mod_eq_zero_of_dvd (hdvd n (2 ^ k.val) a.1 (by omega) heq.symm)
  intro d lo hi hmem
  simp only [List.mem_cons, List.not_mem_nil, or_false, Prod.mk.injEq] at hmem
  rcases hmem with ⟨rfl, rfl, rfl⟩ | ⟨rfl, rfl, rfl⟩
  · let table : List (ℕ × ℕ) := [(37, 4005013372 + 4294967296 * 31), (53, 1430518236 + 4294967296 * 1644559), (47, 455562206 + 4294967296 * 1077), (23, 340830), (41, 2192901942 + 4294967296 * 435), (17, 107286), (67, 337471412 + 4294967296 * (563095921 + 4294967296)), (59, 317803956 + 4294967296 * 19191563), (71, 1795789148 + 4294967296 * (373762145 + 4294967296)), (61, 157097852 + 4294967296 * 4297051), (7, 22), (101, 407981492 + 4294967296 * (23204097 + 4294967296 * (2197825537 + 4294967296 * 4))), (107, 3294734612 + 4294967296 * (940577793 + 4294967296 * (2165833761 + 4294967296 * 288))), (113, 1342292372 + 4294967296 * (320995329 + 4294967296 * (2752513 + 4294967296 * 108046))), (43, 140577046 + 4294967296 * 1673)]
    have hmasks : ∀ a ∈ table, ∀ r : Fin a.1, a.2.testBit r.val = true → ∃ k : Fin 28, 0 < k.val ∧ 2 ^ k.val % a.1 = r.val := by
      intro a ha
      simp only [table, List.mem_cons, List.not_mem_nil, or_false] at ha
      rcases ha with rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl <;> decide +kernel
    have hpranges : ∀ a ∈ table, 1 < a.1 ∧ a.1 < 200 := by
      intro a ha
      simp only [table, List.mem_cons, List.not_mem_nil, or_false] at ha
      rcases ha with rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl <;> norm_num
    let ok : ℕ → Bool := fun i => decide (i < 114 ∨ 29071 < i) || table.any (fun a => a.2.testBit (1181895 * (2 * i + 1) % a.1))
    have hrun : scan ok 15 0 = true := by decide +kernel
    intro t hlo hodd
    let i := t.val / 2
    have hi0 : 114 ≤ i := by dsimp [i]; omega
    have hi1 : i ≤ 29071 := by dsimp [i]; omega
    have hti : 2 * i + 1 = t.val := by dsimp [i]; omega
    have hok := hspec ok 15 0 hrun i (Nat.zero_le i) (by norm_num; omega)
    have hout : ¬(i < 114 ∨ 29071 < i) := by omega
    simp only [ok, hout, decide_false, Bool.false_or, hti] at hok
    exact hextract table 27 (1181895 * t.val) hpranges hmasks (by decide) (by norm_num; omega) hok
  · let table : List (ℕ × ℕ) := [(53, 3580361692 + 4294967296 * 1784879), (59, 988892596 + 4294967296 * 132964107), (61, 1767743356 + 4294967296 * 442610011), (67, 379414452 + 4294967296 * (2710858099 + 4294967296 * 7)), (71, 1797101438 + 4294967296 * (373762417 + 4294967296)), (41, 2192901942 + 4294967296 * 435), (17, 107286), (47, 455562206 + 4294967296 * 1077), (23, 340830), (7, 22), (83, 1884409268 + 4294967296 * (486715691 + 4294967296 * 74887)), (79, 2263690036 + 4294967296 * (1084126289 + 4294967296 * 4875)), (157, 805388692 + 4294967296 * (84017793 + 4294967296 * (537149451 + 4294967296 * (538017932 + 4294967296 * 438313029)))), (97, 2336299356 + 4294967296 * (1615140875 + 4294967296 * (2739044423 + 4294967296))), (113, 1342292374 + 4294967296 * (320995329 + 4294967296 * (2752513 + 4294967296 * 108046))), (31, 65814), (103, 311247764 + 4294967296 * (2709930577 + 4294967296 * (940347649 + 4294967296 * 22))), (101, 408112564 + 4294967296 * (157421965 + 4294967296 * (2197891153 + 4294967296 * 4)))]
    have hmasks : ∀ a ∈ table, ∀ r : Fin a.1, a.2.testBit r.val = true → ∃ k : Fin 36, 0 < k.val ∧ 2 ^ k.val % a.1 = r.val := by
      intro a ha
      simp only [table, List.mem_cons, List.not_mem_nil, or_false] at ha
      rcases ha with rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl <;> decide +kernel
    have hpranges : ∀ a ∈ table, 1 < a.1 ∧ a.1 < 200 := by
      intro a ha
      simp only [table, List.mem_cons, List.not_mem_nil, or_false] at ha
      rcases ha with rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl | rfl <;> norm_num
    let ok : ℕ → Bool := fun i => decide (i < 786 ∨ 201144 < i) || table.any (fun a => a.2.testBit (43730115 * (2 * i + 1) % a.1))
    have hruns : ∀ j : Fin 16, scan ok 14 (16384 * j.val) = true := by
      intro j
      fin_cases j <;> decide +kernel
    intro t hlo hodd
    let i := t.val / 2
    have hi0 : 786 ≤ i := by dsimp [i]; omega
    have hi1 : i ≤ 201144 := by dsimp [i]; omega
    have hti : 2 * i + 1 = t.val := by dsimp [i]; omega
    have hj : i / 16384 < 16 := by omega
    have hh := hruns ⟨i / 16384, hj⟩
    have hok := hspec ok 14 (16384 * (i / 16384)) hh i (by omega) (by norm_num; omega)
    have hout : ¬(i < 786 ∨ 201144 < i) := by omega
    simp only [ok, hout, decide_false, Bool.false_or, hti] at hok
    exact hextract table 35 (43730115 * t.val) hpranges hmasks (by decide) (by norm_num; omega) hok
-- Force divisibility, apply both witness lemmas, then classify the small numbers.
set_option maxHeartbeats 4000000 in
theorem proofSwarmBounded : { n : ℕ | n ≤ 2 ^ 44 ∧ Erdos1142.Erdos1142Prop n } = {4, 7, 15, 21, 45, 75, 105} := by
  classical
  have hdiv : ∀ n : ℕ, Erdos1142.Erdos1142Prop n → ∀ p ∈ ([3, 5, 11, 13, 19, 29, 37] : List ℕ), 2 ^ (p - 1) + p < n → p ∣ n := by
    intro n hn p hp hlarge
    simp only [List.mem_cons, List.not_mem_nil, or_false] at hp
    have hp1 : 1 < p := by
      rcases hp with rfl | rfl | rfl | rfl | rfl | rfl | rfl <;> norm_num
    have hc : ∀ r : Fin p, r.val ≠ 0 → ∃ k : Fin p, 0 < k.val ∧ 2 ^ k.val % p = r.val := by
      rcases hp with rfl | rfl | rfl | rfl | rfl | rfl | rfl <;> decide
    by_contra hnd
    have hr : n % p ≠ 0 := by
      intro hz
      exact hnd (Nat.dvd_of_mod_eq_zero hz)
    obtain ⟨k, hk, hkr⟩ := hc ⟨n % p, Nat.mod_lt n (by omega)⟩ hr
    change 2 ^ k.val % p = n % p at hkr
    have hpow : 2 ^ k.val ≤ 2 ^ (p - 1) := by
      apply Nat.pow_le_pow_right (by norm_num)
      have hkp := k.isLt
      omega
    have hq := hn.2 k.val hk (by omega)
    have hd : p ∣ n - 2 ^ k.val := by
      apply Nat.dvd_of_mod_eq_zero
      rcases hp with rfl | rfl | rfl | rfl | rfl | rfl | rfl <;> omega
    have he := (Nat.dvd_prime hq).mp hd
    omega
  have hbound : ∀ n : ℕ, n ≤ 2 ^ 44 → Erdos1142.Erdos1142Prop n → n ≤ 105 := by
    intro n hb hn
    by_contra! hs
    norm_num at hb
    have hodd : n % 2 = 1 := by
      have hq := hn.2 1 (by norm_num) (by norm_num; omega)
      norm_num at hq
      by_contra hh
      have hd : 2 ∣ n - 2 := by omega
      have he := (Nat.dvd_prime hq).mp hd
      omega
    have hfinish : ∀ d lo hi t : ℕ, (d, lo, hi) ∈ ([(15, 8, 69), (165, 7, 24), (2145, 2, 122), (40755, 7, 6586), (1181895, 228, 58143), (43730115, 1572, 402289)] : List (ℕ × ℕ × ℕ)) → n = d * t → lo ≤ t → t ≤ hi → t % 2 = 1 → False := by
      intro d lo hi t hm ht hl hu ho
      have hc : ∃ k : Fin 44, ∃ p : Fin 200, 0 < k.val ∧ 1 < p.val ∧ 2 ^ k.val + p.val < d * t ∧ (d * t - 2 ^ k.val) % p.val = 0 := by
        change (d, lo, hi) ∈ ([(15, 8, 69), (165, 7, 24), (2145, 2, 122), (40755, 7, 6586)] ++ [(1181895, 228, 58143), (43730115, 1572, 402289)]) at hm
        rcases List.mem_append.mp hm with hm | hm
        · exact smallBandWitness d lo hi hm ⟨t, by omega⟩ hl ho
        · exact largeBandWitness d lo hi hm ⟨t, by omega⟩ hl ho
      obtain ⟨k, p, hk, hp, hlt, hmod⟩ := hc
      rw [← ht] at hlt hmod
      have hq := hn.2 k.val hk (by omega)
      have he := (Nat.dvd_prime hq).mp (Nat.dvd_of_mod_eq_zero hmod)
      omega
    have h3 : 3 ∣ n := hdiv n hn 3 (by simp) (by norm_num; omega)
    have h5 : 5 ∣ n := hdiv n hn 5 (by simp) (by norm_num; omega)
    have hd15 : 15 ∣ n := Nat.Coprime.mul_dvd_of_dvd_of_dvd (by decide : Nat.Coprime 3 5) h3 h5
    clear h3 h5
    by_cases h1035 : n ≤ 1035
    · rcases hd15 with ⟨t, ht⟩
      exact hfinish 15 8 69 t (by simp) ht (by clear hodd; omega) (by clear hodd; omega) (by simpa [ht, Nat.mul_mod] using hodd)
    have h11 : 11 ∣ n := hdiv n hn 11 (by simp) (by norm_num; exact Nat.lt_of_not_ge h1035)
    have hd165 : 165 ∣ n := Nat.Coprime.mul_dvd_of_dvd_of_dvd (by decide : Nat.Coprime 15 11) hd15 h11
    clear hd15 h11
    by_cases h4109 : n ≤ 4109
    · rcases hd165 with ⟨t, ht⟩
      exact hfinish 165 7 24 t (by simp) ht (by clear hodd; omega) (by clear hodd; omega) (by simpa [ht, Nat.mul_mod] using hodd)
    have h13 : 13 ∣ n := hdiv n hn 13 (by simp) (by norm_num; exact Nat.lt_of_not_ge h4109)
    have hd2145 : 2145 ∣ n := Nat.Coprime.mul_dvd_of_dvd_of_dvd (by decide : Nat.Coprime 165 13) hd165 h13
    clear hd165 h13
    by_cases h262163 : n ≤ 262163
    · rcases hd2145 with ⟨t, ht⟩
      exact hfinish 2145 2 122 t (by simp) ht (by clear hodd; omega) (by clear hodd; omega) (by simpa [ht, Nat.mul_mod] using hodd)
    have h19 : 19 ∣ n := hdiv n hn 19 (by simp) (by norm_num; exact Nat.lt_of_not_ge h262163)
    have hd40755 : 40755 ∣ n := Nat.Coprime.mul_dvd_of_dvd_of_dvd (by decide : Nat.Coprime 2145 19) hd2145 h19
    clear hd2145 h19
    by_cases h268435485 : n ≤ 268435485
    · rcases hd40755 with ⟨t, ht⟩
      exact hfinish 40755 7 6586 t (by simp) ht (by clear hodd; omega) (by clear hodd; omega) (by simpa [ht, Nat.mul_mod] using hodd)
    have h29 : 29 ∣ n := hdiv n hn 29 (by simp) (by norm_num; exact Nat.lt_of_not_ge h268435485)
    have hd1181895 : 1181895 ∣ n := Nat.Coprime.mul_dvd_of_dvd_of_dvd (by decide : Nat.Coprime 40755 29) hd40755 h29
    clear hd40755 h29
    by_cases h68719476773 : n ≤ 68719476773
    · rcases hd1181895 with ⟨t, ht⟩
      exact hfinish 1181895 228 58143 t (by simp) ht (by clear hodd; omega) (by clear hodd; omega) (by simpa [ht, Nat.mul_mod] using hodd)
    have h37 : 37 ∣ n := hdiv n hn 37 (by simp) (by norm_num; exact Nat.lt_of_not_ge h68719476773)
    have hd43730115 : 43730115 ∣ n := Nat.Coprime.mul_dvd_of_dvd_of_dvd (by decide : Nat.Coprime 1181895 37) hd1181895 h37
    clear hd1181895 h37
    rcases hd43730115 with ⟨t, ht⟩
    exact hfinish 43730115 1572 402289 t (by simp) ht (by clear hodd; omega) (by clear hodd; omega) (by simpa [ht, Nat.mul_mod] using hodd)
  have hsmall : ∀ m : Fin 106, (m.val = 4 ∨ m.val = 7 ∨ m.val = 15 ∨ m.val = 21 ∨ m.val = 45 ∨ m.val = 75 ∨ m.val = 105) ↔ (2 < m.val ∧ ∀ k : Fin 7, 0 < k.val → 2 ^ k.val < m.val → (m.val - 2 ^ k.val).Prime) := by decide
  ext n
  change (n ≤ 2 ^ 44 ∧ Erdos1142.Erdos1142Prop n) ↔ (n = 4 ∨ n = 7 ∨ n = 15 ∨ n = 21 ∨ n = 45 ∨ n = 75 ∨ n = 105)
  constructor
  · rintro ⟨hb, hn⟩
    have hs := hbound n hb hn
    apply (hsmall ⟨n, by omega⟩).mpr
    exact ⟨hn.1, fun k hk hlt => hn.2 k.val hk hlt⟩
  · intro hn
    have hs : n < 106 := by
      rcases hn with rfl | rfl | rfl | rfl | rfl | rfl | rfl <;> norm_num
    have hh := (hsmall ⟨n, hs⟩).mp hn
    refine ⟨by norm_num; omega, hh.1, ?_⟩
    intro k hk hlt
    have hk7 : k < 7 := by
      by_contra! hh7
      have hpow := Nat.pow_le_pow_right (by norm_num : 1 ≤ (2 : ℕ)) hh7
      norm_num at hpow
      omega
    exact hh.2 ⟨k, hk7⟩ hk hlt
