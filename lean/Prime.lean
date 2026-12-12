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
