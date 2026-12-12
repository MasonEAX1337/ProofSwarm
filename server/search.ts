import { replay, witnessMenu, certificate } from './witness.ts'
import { generates, type Run, type Attempt } from '../shared.ts'

// Actions are trusted, finite building blocks. Codex may sequence actions, never supply executable text.
export const tactics = [
  'rfl',
  'simp',
  'omega',
  'decide',
  'intros',
  'assumption',
  'constructor',
  'contradiction',
  'simp_all',
  'grind',
  'simp [Nat.mul_add, Nat.add_mul, Nat.mul_comm, Nat.add_assoc, Nat.add_comm, Nat.add_left_comm]',
  'induction n <;> simp_all',
  'induction n <;> simp_all [twice] <;> omega',
  'induction n <;> simp_all [tri, Nat.mul_add, Nat.add_mul] <;> omega',
  'induction xs <;> simp_all',
  'simp only [helper]',
  'simp [helper] <;> omega',
  'rw [helper]',
  'cases n <;> simp_all',
  'simp [Nat.mul_add, Nat.add_mul] <;> omega',
  'simp [Nat.add_mod, Nat.mul_mod]',
  'intro h',
  'apply Nat.le_trans',
  'decide +revert',
  'simp [List.reverse_append]',
  'simp [helper]',
]
const sequences = [
  [11, 12, 13, 14, 1, 9, 2, 3],
  [20, 2, 9, 19, 10, 3, 1],
  [0, 1, 3, 2, 9, 10, 19],
  [1, 10, 19, 24, 8, 2, 3],
  [18, 9, 23, 2, 1, 3],
]
export function visible(run: Run, branch: number) {
  return run.attempts.filter(
    (a) =>
      (a.state === 'pruned' || a.state === 'verified') &&
      (run.policy === 'adaptive' || branch === a.branch),
  )
}
export function plan(run: Run, branch: number): Pick<Attempt, 'stage' | 'sharedFrom'> {
  const memory = visible(run, branch)
  const helper = memory.find((a) => a.stage === 'lemma' && a.state === 'verified')
  const own = memory.filter((a) => a.branch === branch)
  // The induction and arithmetic specialists try a supporting lemma first.
  // Reserve a final-goal worker even with a single proposal left.
  const tryLemma = generates(run.engine)
    ? run.agents > 1 && branch === 0 && run.budget - run.attempts.length > 1 && own.length < 2
    : branch < 2 && own.length < 2
  const stage = run.target.lemma && !helper && tryLemma ? 'lemma' : 'goal'
  return { stage, sharedFrom: helper?.branch }
}
export function localAction(run: Run, a: Attempt, reserved: Set<string>) {
  const memory = visible(run, a.branch).filter((m) => m.stage === a.stage)
  if (run.problem === replay.id) {
    const order = [...witnessMenu.slice(a.branch), ...witnessMenu.slice(0, a.branch)]
    return (
      order.find((t) => !memory.some((m) => m.tactic === t) && !reserved.has(a.stage + t)) ??
      order[0]
    )
  }
  const priorities = [
    ...(a.sharedFrom != null ? [16, 17, 25] : []),
    ...sequences[a.branch],
    ...tactics.map((_, i) => i),
  ]
  const context = [
    run.target.definitions,
    a.stage === 'lemma' ? run.target.lemma : run.target.goal,
  ].join(' ')
  const available = priorities.filter(
    (i) =>
      (!tactics[i].includes('helper') || a.sharedFrom != null) &&
      ['twice', 'tri', 'xs'].every((name) => !tactics[i].includes(name) || context.includes(name)),
  )
  const choice =
    available.find(
      (i) => !memory.some((m) => m.tactic === tactics[i]) && !reserved.has(a.stage + tactics[i]),
    ) ?? available[0]
  return tactics[choice]
}
export function allocate(run: Run, count: number) {
  const slots: number[] = []
  for (let i = 0; i < count; i++) {
    if (run.policy !== 'adaptive') {
      slots.push((run.attempts.length + i) % run.agents)
      continue
    }
    // UCB1 with virtual visits within a batch. A checked supporting lemma earns one unit.
    const scores = Array.from({ length: run.agents }, (_, branch) => {
      const attempts = run.attempts.filter((a) => a.branch === branch)
      const visits = attempts.length + slots.filter((b) => b === branch).length
      const reward = attempts.filter((a) => a.state === 'verified').length
      return visits === 0
        ? Infinity
        : reward / visits + Math.sqrt((2 * Math.log(1 + run.attempts.length + i)) / visits)
    })
    slots.push(scores.indexOf(Math.max(...scores)))
  }
  return slots
}
export function source(run: Run, a: Attempt, tactic: string) {
  const p = run.target
  if (p.id === replay.id) tactic = certificate(tactic)
  const helper =
    a.sharedFrom == null
      ? undefined
      : run.attempts.find(
          (m) => m.branch === a.sharedFrom && m.stage === 'lemma' && m.state === 'verified',
        )
  return [
    'import Std',
    'set_option autoImplicit false',
    'set_option maxHeartbeats 1000000',
    p.definitions,
    helper && 'theorem helper ' + p.lemma + ' := by\n  ' + helper.tactic,
    'theorem ' +
      (a.stage === 'lemma' ? 'helper ' + p.lemma : 'candidate ' + p.goal) +
      ' := by\n  ' +
      tactic,
    '#print axioms ' + (a.stage === 'lemma' ? 'helper' : 'candidate'),
    '',
  ]
    .filter((v) => v != null)
    .join('\n')
}
