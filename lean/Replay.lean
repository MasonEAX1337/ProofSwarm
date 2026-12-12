import Std
set_option autoImplicit false
set_option maxHeartbeats 1000000
set_option maxRecDepth 4096
-- Primality using the divisor characterization from elementary arithmetic.
def PrimeNat (p : Nat) : Prop :=
  2 ≤ p ∧ ∀ d : Nat, d ∣ p → d = 1 ∨ d = p

theorem trial {p : Nat} (bound : Nat) (hp : 2 ≤ p)
    (large : p < bound * bound)
    (check : (List.range bound).all (fun d => d < 2 || p % d != 0) = true) :
    PrimeNat p := by
  have small : ∀ d, d ∣ p → d < bound → d = 1 := by
    intro d divides lt
    have ok := List.all_eq_true.mp check d (List.mem_range.mpr lt)
    have nonzero : d ≠ 0 := by
      intro h
      rw [h] at divides
      simp at divides
      omega
    simp [Nat.mod_eq_zero_of_dvd divides] at ok
    omega
  refine ⟨hp, ?_⟩
  intro d divides
  by_cases h : d < bound
  · exact Or.inl (small d divides h)
  obtain ⟨q, eq⟩ := divides
  have lt : q < bound := by
    apply Nat.lt_of_not_ge
    intro ge
    have lower := Nat.mul_le_mul (Nat.le_of_not_lt h) ge
    omega
  have unit := small q (by rw [eq]; exact Nat.dvd_mul_left q d) lt
  right
  simpa [unit] using eq.symm

theorem candidate : ∀ n : Nat, 2 ≤ n → n ≤ 19 → ∃ k : Nat, 0 < k ∧ PrimeNat (2 * n ^ k - 1) := by
  intro n lo hi
  by_cases h : n = 2
  · subst n
    exact ⟨1, by decide, trial 2 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 3
  · subst n
    exact ⟨1, by decide, trial 3 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 4
  · subst n
    exact ⟨1, by decide, trial 3 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 5
  · subst n
    exact ⟨4, by decide, trial 36 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 6
  · subst n
    exact ⟨1, by decide, trial 4 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 7
  · subst n
    exact ⟨1, by decide, trial 4 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 8
  · subst n
    exact ⟨2, by decide, trial 12 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 9
  · subst n
    exact ⟨1, by decide, trial 5 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 10
  · subst n
    exact ⟨1, by decide, trial 5 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 11
  · subst n
    exact ⟨2, by decide, trial 16 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 12
  · subst n
    exact ⟨1, by decide, trial 5 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 13
  · subst n
    exact ⟨2, by decide, trial 19 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 14
  · subst n
    exact ⟨4, by decide, trial 278 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 15
  · subst n
    exact ⟨1, by decide, trial 6 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 16
  · subst n
    exact ⟨1, by decide, trial 6 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 17
  · subst n
    exact ⟨2, by decide, trial 25 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 18
  · subst n
    exact ⟨2, by decide, trial 26 (by decide) (by decide) (by decide)⟩
  by_cases h : n = 19
  · subst n
    exact ⟨1, by decide, trial 7 (by decide) (by decide) (by decide)⟩
  omega
#print axioms candidate
