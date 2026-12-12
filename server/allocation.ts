export const roles = ['Planner', 'Explorer', 'Prover', 'Repairer', 'Synthesizer'] as const
export type Role = (typeof roles)[number]
export type Credit = { branch: number; score: number }
export type Outcome = 'planned' | 'goal' | 'newLemma' | 'duplicate' | 'invalid' | 'failed'
export function reward(outcome: Outcome) {
  return { planned: 0, goal: 10, newLemma: 2, duplicate: -1, invalid: 0, failed: 0 }[outcome]
}
// One credit per required helper, paid to its author, never merely for retrieval.
export function creditReuse(
  history: Credit[],
  authors: Map<string, number>,
  required: Set<string>,
) {
  for (const id of required) {
    const index = authors.get(id)
    if (index !== undefined) history[index].score += 3
  }
}
export function selectBranch(
  policy: 'adaptive' | 'collaborative',
  history: Credit[],
  agents: number,
) {
  if (!Number.isInteger(agents) || agents < 1 || agents > 5) throw Error('Invalid worker count')
  if (policy === 'collaborative') return history.length % agents
  const scores = Array.from({ length: agents }, (_, branch) => {
    const visits = history.filter((c) => c.branch === branch)
    if (!visits.length) return Infinity
    const reward = visits.reduce((n, x) => n + x.score, 0)
    return reward / visits.length + Math.sqrt((2 * Math.log(1 + history.length)) / visits.length)
  })
  return scores.indexOf(Math.max(...scores))
}
