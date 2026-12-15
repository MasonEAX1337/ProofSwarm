export const policies = {
  single: 'Single agent',
  independent: 'Independent',
  adaptive: 'Adaptive swarm',
} as const
export const branches = [
  'Induction',
  'Modular arithmetic',
  'Direct proof',
  'Simplification',
  'Case analysis',
]
export type Policy = keyof typeof policies
export type Problem = {
  id: string
  name: string
  goal: string
  field: string
  definitions?: string
  lemma?: string
  source?: string
  scope?: string
  official?: {
    reference?: boolean
    module: string
    target: string
    path: string
    line?: number
    checker: string
    formalConjectures: string
    mathlib: string
    toolchain: string
  }
}
export type CatalogItem = {
  id: string
  title: string
  fields: string[]
  kind: string
  lean?: string
  statement?: string
  solved?: boolean
  source: string
  module?: string
  decl?: string
  upstreamCommit?: string
}
export const engines = {
  reference: 'Replay reference proof · Mathlib',
  local: 'Local tactics · Lean 4',
  repair: 'Local proof repair · Docker',
  proof: 'Codex proof generation · Docker',
  codex: 'Codex tactic selection',
}
export const finiteStep = 'OeisA119591.conjecture.R1.H1'
export function availableEngines(target: Problem) {
  const { reference, ...local } = engines
  if (!target.official) return local
  return {
    ...(target.official.reference ? { reference } : {}),
    ...(target.id === finiteStep ? { repair: 'Witness search · Mathlib' } : {}),
    proof: engines.proof,
  }
}
export const usesCodex = (engine: string) => engine === 'proof' || engine === 'codex'
export const generates = (engine: string) => engine === 'proof' || engine === 'repair'
export type Config = {
  problem: string
  policy: Policy
  agents: number
  budget: number
  minutes: number
  engine: keyof typeof engines
}
export type Attempt = {
  index: number
  branch: number
  stage: 'lemma' | 'goal'
  state: 'active' | 'verified' | 'pruned' | 'error'
  started: number
  ended?: number
  tactic?: string
  code?: string
  log?: string
  revisionOf?: number
  verifier?: 'docker' | 'host' | 'mathlib'
  receipt?: unknown
  checking?: number
  tokens?: number
  cached?: number
  output?: number
  sharedFrom?: number
  notes?: string
}
export type Run = Config & {
  queue?: { seed: string; priority: number; quotas: Record<string, number> }
  control?: import('./server/forecast/guard.ts').Control
  forecast?: import('./server/forecast/guard.ts').Notice
  id: string
  target: Problem
  model: string
  created: number
  elapsed: number
  since?: number
  reason?: string
  status: 'Running' | 'Paused' | 'Verified' | 'Exhausted' | 'Stopped'
  attempts: Attempt[]
  cohort?: string
}
export type State = {
  workspaceStage?: string
  busy: boolean
  docker: boolean
  mathlib: boolean
  mathlibTargets: number
  authIssue?: string
  runs: Run[]
  problems: Problem[]
  lean: string
  codex: boolean
  model: string
}
export const duration = (run: Run) =>
  run.elapsed + (run.since ? Math.max(0, Date.now() - run.since) : 0)
export function summary(runs: Run[]) {
  const attempts = runs.flatMap((r) => r.attempts)
  const completed = runs.filter((r) => r.status === 'Verified' || r.status === 'Exhausted')
  const verified = completed.filter((r) => r.status === 'Verified').length
  const tokens = attempts.reduce((sum, a) => sum + (a.tokens ?? 0), 0)
  const duplicates = runs.reduce((sum, r) => {
    const keys = r.attempts.filter((a) => a.code).map((a) => a.code)
    return sum + keys.length - new Set(keys).size
  }, 0)
  return {
    active: attempts.filter((a) => a.state === 'active').length,
    verified,
    completed: completed.length,
    rate: completed.length ? Math.round((100 * verified) / completed.length) : 0,
    tokens,
    duplicates,
    reused: attempts.filter((a) => a.sharedFrom != null && a.sharedFrom !== a.branch).length,
    attempts: attempts.length,
    missingUsage: runs.some(
      (r) =>
        usesCodex(r.engine) &&
        r.attempts.some((a) => a.state !== 'active' && a.tokens === undefined),
    ),
  }
}

export function strategy(r: Run, i: number) {
  if (r.engine === 'reference') return 'Reference replay'
  if (r.problem === finiteStep && r.engine === 'repair') return 'Witness search ' + (i + 1)
  if (r.engine === 'repair') return 'Repair worker ' + (i + 1)
  if (r.engine === 'proof' && r.policy === 'single') return 'Proof writer'
  return r.problem === 'A119591.H1' ? 'Witness search ' + (i + 1) : branches[i]
}
