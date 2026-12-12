import OMAReductions.R_OeisA119591_conjecture_R1

set_option maxHeartbeats 4000000 in
theorem OMA.solution : OMA.R_OeisA119591_conjecture_R1.H1 := by
  intro n lo hi
  by_cases h : n = 2
  · subst n
    exact ⟨1, by decide, by norm_num⟩
  by_cases h : n = 3
  · subst n
    exact ⟨1, by decide, by norm_num⟩
  by_cases h : n = 4
  · subst n
    exact ⟨1, by decide, by norm_num⟩
  by_cases h : n = 5
  · subst n
    exact ⟨4, by decide, by norm_num⟩
  by_cases h : n = 6
  · subst n
    exact ⟨1, by decide, by norm_num⟩
  by_cases h : n = 7
  · subst n
    exact ⟨1, by decide, by norm_num⟩
  by_cases h : n = 8
  · subst n
    exact ⟨2, by decide, by norm_num⟩
  by_cases h : n = 9
  · subst n
    exact ⟨1, by decide, by norm_num⟩
  by_cases h : n = 10
  · subst n
    exact ⟨1, by decide, by norm_num⟩
  by_cases h : n = 11
  · subst n
    exact ⟨2, by decide, by norm_num⟩
  by_cases h : n = 12
  · subst n
    exact ⟨1, by decide, by norm_num⟩
  by_cases h : n = 13
  · subst n
    exact ⟨2, by decide, by norm_num⟩
  by_cases h : n = 14
  · subst n
    exact ⟨4, by decide, by norm_num⟩
  by_cases h : n = 15
  · subst n
    exact ⟨1, by decide, by norm_num⟩
  by_cases h : n = 16
  · subst n
    exact ⟨1, by decide, by norm_num⟩
  by_cases h : n = 17
  · subst n
    exact ⟨2, by decide, by norm_num⟩
  by_cases h : n = 18
  · subst n
    exact ⟨2, by decide, by norm_num⟩
  by_cases h : n = 19
  · subst n
    exact ⟨1, by decide, by norm_num⟩
  omega
