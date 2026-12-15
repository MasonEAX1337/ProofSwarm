import Mathlib

theorem rectangle_area (w h : ℕ) : w * h = h * w := by
  exact Nat.mul_comm w h

example : ∀ (w h : ℕ), w * h = h * w := @rectangle_area
#print axioms rectangle_area
