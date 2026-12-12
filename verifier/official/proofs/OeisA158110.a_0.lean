import FormalConjectures.OEIS.«158110»

open OeisA158110 PowerSeries

theorem OMA.solution : type_of% @OeisA158110.a_0 := by
  have h : constantCoeff (logSeries 2 3) = 0 := by
    simp [logSeries, constantCoeff_mk]
  unfold a
  rw [coeff_subst' (HasSubst.of_constantCoeff_zero h), finsum_eq_single _ 0]
  · simp [coeff_zero_eq_constantCoeff_apply, constantCoeff_exp]
  · intro d hd
    rw [coeff_zero_eq_constantCoeff_apply, map_pow, h, zero_pow hd, smul_zero]
