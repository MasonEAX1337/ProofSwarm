// Public examples only. The client selects a key and edits the tactic block.
// Never accept a goal, declaration, import, diagnostic or checker from a client.
export const examples = {
  add_swap: {
    title: 'Addition commutes',
    goal: 'a + b = b + a',
    proof: 'exact Nat.add_com a b',
  },
  missing_bound: {
    title: 'Missing hypothesis',
    goal: 'a < b + 1',
    proof: 'exact Nat.lt_succ_of_l',
  },
} as const
export type Example = keyof typeof examples
export const statement = (id: Example) => '(a b : ℕ) : ' + examples[id].goal
export const writerSeconds = 120
export type Diagnostic = { line: number; column: number; message: string }
export type Verified = {
  proof: string
  file: string
  sha256: string
  audit: string
  mathlib: string
  checks: 2
}
export type WorkspaceResult = {
  diagnostic?: Diagnostic
  elapsedMs: number
  calls: 0 | 1
  tokens: number | null
} & (
  | { status: 'verified'; verified: Verified }
  | { status: 'unverified'; reason: string; ticket?: string }
)
