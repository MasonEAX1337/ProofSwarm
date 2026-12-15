import { splitGoal } from '../decomposition.ts'
import { normalizedDiagnostic } from '../forecast/policy.ts'
import { guideAttempt } from '../attempt.ts'
import { symbolFor } from '../lemmas.ts'
import { sha } from '../../verifier/official/pins.ts'
import { reserve, type Candidate } from './manifest.ts'
import type { Report, Task, Job, Check } from './controller.ts'

export const goal = (c: Candidate) => c.statement.replace(/^theorem\s+\S+\s*:\s*/, '').trim()
export function graphFor(c: Candidate) {
  try {
    return splitGoal(
      { id: c.id, field: c.cohort, name: c.id, scope: 'development', goal: c.statement },
      5,
    )
  } catch {
    return undefined
  }
}
export function category(log: string) {
  const msg = normalizedDiagnostic(log)
  return (
    [
      'unsolved goals',
      'unknown identifier',
      'unknown constant',
      'type mismatch',
      'tactic',
      'failed to synthesize',
      'unexpected token',
      'lint:',
    ].find((x) => msg.toLowerCase().includes(x)) ?? sha(msg)
  )
}
export function repeated(history: Check[], last: Check) {
  const fingerprint = (x: Check) =>
    JSON.stringify([x.key, x.proof.trim().replace(/\s+/g, ' '), normalizedDiagnostic(x.log)])
  return history.filter((x) => fingerprint(x) === fingerprint(last)).length >= 2
}
function task(
  r: Report,
  key: string,
  role: string,
  index: number,
  history: Check[],
  deps: Check[],
): Task {
  const target = r.target!
  const objective =
    key === 'goal'
      ? goal(target)
      : graphFor(target)!.graph.steps.find((x) => x.key === key)!.statement
  const facts = deps.map((c) => ({ name: symbolFor(c.statement), statement: c.statement }))
  const failures = history.filter((x) => !x.ok).slice(-2)
  const prompt = guideAttempt(
    [
      'You are one Lean 4.33.1 writer in a bounded autonomous proof search. Return JSON with proof and note. Do not use tools, search sources or invoke the target itself.',
      'Only plain tactics after := by. No placeholder, commands, comments, @ or leading by. The proof runs outside the imported namespace. Use only valid Mathlib results or prove what is needed. Keep the note short.',
      'Role: ' +
        role +
        '. ' +
        (
          {
            direct: 'Try a direct structural argument.',
            alternative: 'Try a distinct indirect argument or a reduction to library results.',
            helper: 'Prove only the assigned independent prerequisite.',
            repair:
              'Correct the specific Lean failure using the checked evidence. Change the failed method.',
            switch:
              'Try a substantially different mathematical approach. Do not repeat earlier scripts.',
            format: 'Return a valid tactic body after the malformed response.',
          } as Record<string, string>
        )[role],
      JSON.stringify({
        imports: [target.module],
        goal: objective,
        issue: role === 'format' ? r.attempts.find((a) => a.issue)?.issue : undefined,
        definitions: target.definitions ?? '',
        availableLocalFacts: facts,
        feedback: failures.map((x) => ({
          script: x.proof.slice(0, 2000),
          error: x.log.slice(-1800),
        })),
      }),
    ].join('\n'),
    objective,
  )
  return {
    key,
    role,
    statement: objective,
    slot: r.calls + index + 1,
    wave: r.waves + 1,
    agent: 'writer-' + (r.calls + index + 1),
    dependencies: deps.map((x) => x.key),
    parents: [...new Set([...deps, ...failures].map((x) => x.slot))],
    prompt,
  }
}
type Choice = {
  reason: string
  alternative: string
  tasks: Task[]
  minSeconds: number
  protectedCalls: number
  compose?: Job
}
export function decide(r: Report): Choice {
  const initial = { tasks: [], minSeconds: 0, protectedCalls: 0 }
  const stop = (reason: string): Choice => ({
    ...initial,
    reason,
    alternative: 'Preserve the decisive rejection for independent replay.',
  })
  const checks = r.checks.filter((x) => x.role !== 'replay')
  const facts = checks.filter((x) => x.key !== 'goal' && x.ok)
  const graph = r.graph ? graphFor(r.target!) : undefined
  const fits = (n: number, s: number) =>
    r.remaining.seconds >= s && r.remaining.calls >= n && (r.remaining.tokens ?? 0) >= n * reserve
  const history = (key: string) => checks.filter((x) => x.key === key)
  if (
    graph &&
    facts.length === graph.graph.steps.length &&
    !checks.some((x) => x.role === 'compose') &&
    fits(0, 390)
  )
    return {
      ...initial,
      minSeconds: 390,
      compose: {
        slot: 0,
        key: 'goal',
        role: 'compose',
        statement: goal(r.target!),
        dependencies: facts.map((x) => x.key),
        proof: graph.proof,
      },
      reason: 'Both prerequisites checked. Compose without another writer.',
      alternative: 'Spend another call on synthesis.',
    }
  if (!fits(1, 510)) return stop('No final generation and two serial checks fit.')
  if (!r.calls) {
    const tasks = [task(r, 'goal', 'direct', 0, [], [])]
    if (graph && fits(4, 1050)) {
      for (const node of graph.graph.steps)
        tasks.push(task(r, node.key, 'helper', tasks.length, [], []))
      return {
        tasks,
        protectedCalls: 1,
        minSeconds: 1050,
        reason: 'Two independent prerequisites and a whole-proof route fit.',
        alternative: 'Direct only.',
      }
    }
    if (fits(3, 990)) tasks.push(task(r, 'goal', 'alternative', 1, [], []))
    return {
      tasks,
      protectedCalls: tasks.length === 2 ? 1 : 0,
      minSeconds: tasks.length === 2 ? 990 : 510,
      reason:
        tasks.length === 2
          ? 'Two distinct direct approaches fit.'
          : 'Protect the final proof opportunity.',
      alternative: 'Spend on prerequisites.',
    }
  }
  if (graph && facts.length === 1 && fits(2, 750)) {
    const missing = graph.graph.steps.find((x) => x.key !== facts[0].key)!
    const attempts = history(missing.key)
    if (attempts.length === 1 && !attempts[0].ok)
      return {
        tasks: [task(r, missing.key, 'repair', 0, attempts, [])],
        protectedCalls: 1,
        minSeconds: 750,
        reason: 'One checked prerequisite remains. Repair its specific failure.',
        alternative: 'Abandon the graph.',
      }
  }
  const full = history('goal')
  const last = full.at(-1)
  const prior = r.attempts.at(-1)
  if (!last) {
    if (
      prior &&
      r.attempts.filter((x) => x.error === 'format' && x.issue).length === 1 &&
      !r.attempts.some((x) => x.role === 'format') &&
      fits(2, 630)
    )
      return {
        tasks: [task(r, 'goal', 'format', 0, [], facts)],
        minSeconds: 630,
        protectedCalls: 1,
        reason: 'Correct one malformed response while protecting the final slot.',
        alternative: 'Close without a valid submission.',
      }
    return stop('No usable whole-proof feedback.')
  }
  if (r.attempts.some((x) => x.role === 'switch')) return stop('Alternative route exhausted.')
  if (
    full.length >= 2 &&
    repeated(full, last) &&
    !facts.some((f) => !last.dependencies.includes(f.key))
  )
    return stop('Repeated proof and diagnostic. No new evidence.')
  if (prior?.error && prior.key === 'goal')
    return stop('No new evidence after an unusable response.')
  const role = full.some((x) => x.role === 'repair') ? 'switch' : 'repair'
  return {
    tasks: [task(r, 'goal', role, 0, full, facts)],
    minSeconds: 510,
    protectedCalls: 0,
    reason:
      role === 'repair'
        ? 'Share the rejected proof and Lean diagnostic.'
        : 'Retire repeated failures and switch mathematical approach.',
    alternative: role === 'repair' ? 'Blind restart.' : 'Stop and audit the last rejection.',
  }
}
