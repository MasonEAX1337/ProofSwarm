import { byId, replayCode } from './official.ts'
import { checkMathlib } from './mathlib.ts'
import { isolated } from './container.ts'
import { generatedSource, repairParent, InvalidProof, repair } from './proofs.ts'
import { replay, witnessMenu, certificate } from './witness.ts'
import { randomUUID } from 'node:crypto'
import {
  availableEngines,
  finiteStep,
  duration,
  generates,
  usesCodex,
  type Config,
  type Run,
  type Attempt,
} from '../shared.ts'
import { problems } from './problems.ts'
import { allocate, localAction, plan, source } from './search.ts'
import { verify, codex, model } from './adapters.ts'

export function resolveTarget(c: Config) {
  const target = problems.find((p) => p.id === c.problem) ?? byId(c.problem)
  if (!target || !Object.hasOwn(availableEngines(target), c.engine)) return
  if (c.engine === 'reference' && (c.policy !== 'single' || c.budget !== 1)) return
  return target
}
export function createRun(c: Config, cohort?: string): Run {
  const target = resolveTarget(c)
  if (!target) throw Error('Unsupported engine or problem')
  return {
    ...c,
    target,
    agents: c.policy === 'single' ? 1 : c.agents,
    id: randomUUID(),
    model:
      c.engine === 'reference'
        ? 'Reviewed proof'
        : c.problem === finiteStep && c.engine === 'repair'
          ? 'Bounded witnesses'
          : usesCodex(c.engine)
            ? model
            : c.engine === 'repair'
              ? 'Lean feedback v1'
              : 'Tactic portfolio v1',
    status: 'Running',
    created: Date.now(),
    elapsed: 0,
    attempts: [],
    cohort,
  }
}
export function finish(r: Run, status: Run['status'], reason?: string) {
  r.elapsed = duration(r)
  delete r.since
  r.status = status
  r.reason = reason
}
export function recover(r: Run, checkpoint: number) {
  if (!r.since && r.status !== 'Running') return
  for (const a of r.attempts.filter((a) => a.state === 'active')) {
    a.state = 'error'
    a.log = 'Worker interrupted'
    a.ended = checkpoint
  }
  if (r.since) r.elapsed += Math.max(0, checkpoint - r.since)
  delete r.since
  if (r.status !== 'Stopped')
    finish(
      r,
      r.attempts.some((a) => a.state === 'verified' && a.stage === 'goal') ? 'Verified' : 'Paused',
      'Runner restarted. Reserved attempts still count.',
    )
}
type Save = (r: Run) => void
export async function drive(r: Run, save: Save, worker = verify, propose = codex) {
  const writing = generates(r.engine)
  const target = resolveTarget(r)
  if (!target || JSON.stringify(target.official) !== JSON.stringify(r.target.official)) {
    finish(r, 'Paused', 'Target or checker version changed. Start a new run.')
    save(r)
    return
  }
  r.since = Date.now()
  const remaining = () => r.minutes * 60000 - duration(r)
  save(r)
  while (r.status === 'Running') {
    if (r.attempts.length >= r.budget || remaining() <= 0) {
      finish(r, 'Exhausted', 'Run limit reached')
      break
    }
    const finiteSpace =
      r.problem === finiteStep && r.engine === 'repair'
        ? new Set(witnessMenu.map((choice) => certificate(choice, true))).size
        : r.problem === replay.id && r.engine === 'local'
          ? witnessMenu.length
          : Infinity
    const space = finiteSpace * (r.policy === 'independent' ? r.agents : 1)
    const count = Math.min(r.agents, r.budget - r.attempts.length, space - r.attempts.length)
    if (count <= 0) {
      finish(r, 'Exhausted', 'Witness search space exhausted')
      break
    }
    const slots = allocate(r, count)
    const reserved = new Set<string>()
    const batch = slots.map((branch, i) => {
      const a: Attempt = {
        index: r.attempts.length + i + 1,
        branch,
        ...plan(r, branch),
        started: Date.now(),
        state: 'active',
      }
      if (writing) a.revisionOf = repairParent(r, a)?.index
      if (r.engine === 'local') {
        a.tactic = localAction(r, a, reserved)
        if (r.policy === 'adaptive') reserved.add(a.stage + a.tactic)
      }
      return a
    })
    // Reserve the entire batch before spending any allowance.
    r.attempts.push(...batch)
    save(r)
    const snapshot = structuredClone(r)
    await Promise.all(
      batch.map(async (a) => {
        try {
          if (r.engine === 'repair') Object.assign(a, repair(snapshot, a, reserved))
          if (usesCodex(r.engine))
            Object.assign(a, await propose(snapshot, a, Math.max(1, Math.min(180000, remaining()))))
          if (remaining() <= 0) throw Error('Run limit reached')
          a.code =
            r.engine === 'reference'
              ? replayCode(r.problem)
              : writing
                ? generatedSource(snapshot, a)
                : source(snapshot, a, a.tactic!)
          a.verifier = r.target.official ? 'mathlib' : writing ? 'docker' : 'host'
          a.checking = Date.now()
          save(r)
          const check = writing ? isolated : worker
          const result = r.target.official
            ? await checkMathlib(r.target, a.code, Math.max(1, Math.min(300000, remaining())))
            : await check(
                a.code,
                a.stage === 'lemma' ? 'helper' : 'candidate',
                Math.max(1, Math.min(writing ? 30000 : 15000, remaining())),
              )
          if ('receipt' in result) a.receipt = result.receipt
          a.state = result.ok ? 'verified' : 'pruned'
          a.log = result.log
        } catch (error) {
          a.state = error instanceof InvalidProof ? 'pruned' : 'error'
          a.log = error instanceof Error ? error.message : 'Worker failed'
        }
        a.ended = Date.now()
        save(r)
      }),
    )
    const failed = batch.find((a) => a.state === 'error')
    if ((r.status as string) === 'Stopped') break
    if (batch.some((a) => a.stage === 'goal' && a.state === 'verified')) finish(r, 'Verified')
    else if (remaining() <= 0) finish(r, 'Exhausted', 'Time limit reached')
    else if (failed)
      finish(
        r,
        'Paused',
        failed.log +
          (r.attempts.length >= r.budget
            ? ' Attempt limit reached. Start a new run to retry.'
            : ''),
      )
    else if (r.attempts.length === r.budget) finish(r, 'Exhausted', 'Attempt limit reached')
  }
  if (r.since) finish(r, r.status, r.reason)
  save(r)
}
