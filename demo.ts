// New, public demonstration data. Never read a user's notebook or research archive.
export const demoSource =
  'theorem rectangle_area (w h : ℕ) : w * h = h * w := by\n  exact Nat.mul_com w h'
export const demoSolution = 'exact Nat.mul_comm w h'
export type Step =
  | 'opened'
  | 'setup needed'
  | 'checking'
  | 'no repair'
  | 'verification interrupted'
  | 'verified'
  | 'applied'
  | 'export requested'
  | 'closed'
  | 'edited'
export type Journey = { events: { step: Step; ms: number }[]; firstExportMs?: number }
export function measure(journey: Journey, step: Step, ms: number): Journey {
  const time = Math.max(0, Math.round(ms))
  return {
    events: [...journey.events, { step, ms: time }].slice(-50),
    firstExportMs: journey.firstExportMs ?? (step === 'export requested' ? time : undefined),
  }
}
