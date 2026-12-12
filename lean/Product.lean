import Std
set_option autoImplicit false
set_option maxHeartbeats 1000000
theorem candidate (n m : Nat) : (n + 1) * (m + 1) = n * m + n + m + 1 := by
  simp only [Nat.mul_add, Nat.add_mul, Nat.one_mul, Nat.mul_one] <;> omega
#print axioms candidate
