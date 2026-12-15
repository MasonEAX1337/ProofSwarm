import assert from 'node:assert/strict'
import { execute } from '../adapters.ts'
import { readCertificate, packageAccepted } from '../evaluation.ts'
import {
  directModule,
  closure,
  combinedTactic,
  inspectHelper,
  proveHelper,
  source,
  type Lemma,
} from '../lemmas.ts'
import { byId } from '../official.ts'
import { proofBody } from '../proofs.ts'
import { officialWorker, helperWorker } from '../mathlib.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { type Candidate, noAnswer, hash } from './manifest.ts'
import { goal, graphFor } from './decide.ts'
import type { IO, Job, Check, Verdict } from './controller.ts'

function original(c: Candidate) {
  const t = byId(c.id)
  assert(
    t?.official &&
      !t.official.reference &&
      t.goal === c.statement &&
      directModule(t) === c.module &&
      !noAnswer.test(c.statement),
  )
  assert(['Known', 'Warmup'].includes(t.field))
  return t
}
function wrapper(c: Candidate, body: string) {
  return (
    'import ' +
    c.module +
    '\n\nset_option maxHeartbeats 4000000 in\ntheorem OMA.solution : ' +
    original(c).official!.target +
    ' := by\n  ' +
    proofBody(body).replaceAll('\n', '\n  ') +
    '\n'
  )
}
export function disallowed(c: Candidate, body: string) {
  const name = original(c).official!.target.split('@')[1]
  const leaf = name.split('.').at(-1)!
  return (
    body.includes(name) ||
    body.split(/[^\p{L}\p{N}_']/u).includes(leaf) ||
    /\b(?:sorryAx|solution|exact\?|apply\?)\b/.test(body)
  )
}
export function leanFailure(log: string) {
  return (
    /does not compile/i.test(log) &&
    /\.lean:\d+:\d+: error/.test(log) &&
    !/timed out|heartbeat|timeout|unknown module|failed to load|failed to import|out of memory|stack overflow|interrupted|killed|panic|internal error/i.test(
      log,
    )
  )
}

// Prove definitional equality to the pinned type, not the theorem. Recombination
// consumes universally bound assumptions only. No source prefix enters the prompt.
export const probe: IO['probe'] = async (c, ms) => {
  const deadline = Date.now() + ms
  const limit = (cap: number) => {
    const left = deadline - Date.now()
    assert(left > 0)
    return Math.min(cap, left)
  }
  const target = original(c)
  const incomplete = await officialWorker(target, wrapper(c, 'skip'), limit(180000))
  if (incomplete.ok || !leanFailure(incomplete.log) || !incomplete.log.includes('unsolved goals'))
    throw Error('Invalid incomplete control')
  const graph = graphFor(c)
  const type = '(' + target.official!.target + ')'
  async function check(split: boolean) {
    const code = [
      'import ' + c.module,
      'import Lean',
      'set_option autoImplicit false',
      'theorem ps_goal_identity : (' + goal(c).replace(/\s+/g, ' ') + ') = ' + type + ' := by rfl',
      ...(split
        ? [
            'example ' +
              graph!.graph.steps.map((x) => '(' + x.key + ' : ' + x.statement + ')').join(' ') +
              ' : ' +
              type +
              ' := by exact ⟨h1, h2⟩',
          ]
        : []),
      '#print axioms ps_goal_identity',
      '',
    ].join('\n')
    const raw = await helperWorker(c.module, code, limit(120000))
    const v = inspectHelper(code, 'ps_goal_identity', raw.code, raw.out)
    if (
      !v.ok &&
      /heartbeat|timeout|unknown module|failed to import|failed to load|out of memory|internal error/i.test(
        v.log,
      )
    )
      throw Error('Statement worker fault')
    return { ok: v.ok, hash: sha(code), verdict: sha(v.log), worker: raw.worker }
  }
  const first = await check(!!graph)
  const fallback = graph && !first.ok ? await check(false) : undefined
  const eligible = first.ok || !!fallback?.ok
  const controls = {
    incomplete: {
      worker: incomplete.worker,
      diagnostic: sha(incomplete.log),
      source: sha(wrapper(c, 'skip')),
      result: 'unsolved goals',
    },
    first,
    fallback: fallback ?? null,
    statement: sha(goal(c)),
    module: sha(c.module),
    definitions: sha(''),
  }
  return {
    eligible,
    graph: !!graph && first.ok,
    controls,
    evidence: hash(controls),
    reason: !eligible
      ? 'Statement requires unresolved context'
      : first.ok && graph
        ? 'Exact type and both prerequisites checked'
        : 'graph_unavailable',
  }
}

export function generate(c: Candidate, job: Job, deps: Check[]) {
  const t = original(c)
  assert(!disallowed(c, job.proof))
  if (job.key !== 'goal') {
    assert(!deps.length)
    return source(c.module, { statement: job.statement, proof: job.proof, dependencies: [] }, [])
  }
  const library = deps.map((x) => x.receipt as Lemma)
  const helpers = closure(
    t,
    library,
    library.map((x) => x.id),
  )
  return wrapper(c, combinedTactic(helpers, job.proof))
}
export async function certify(input: unknown, timeout: number): Promise<Verdict> {
  const { item, target } = readCertificate(input)
  const v = await officialWorker(target, item.code, timeout)
  if (v.ok) packageAccepted(target.id, item.code, v.receipt)
  else if (!leanFailure(v.log)) throw Error('Whole-proof check did not reach a valid Lean verdict')
  return { ...v, code: item.code, receipt: v.receipt ?? null }
}
export async function fresh(problem: string, code: string, timeout: number): Promise<Verdict> {
  const item = { problem, sha256: sha(code), pins: versions, code }
  const result = await execute(
    process.execPath,
    ['benchmarks/campaign/verify.ts', String(timeout - 5000)],
    timeout,
    undefined,
    JSON.stringify(item),
  )
  assert.equal(result.code, 0, 'Independent checker did not return')
  const v: Verdict = JSON.parse(result.out.split('\n')[0])
  assert.equal(v.code, code)
  if (v.ok) packageAccepted(problem, code, v.receipt)
  else assert(leanFailure(v.log))
  return v
}
export const check: IO['check'] = async (job, c, deps, timeout, prior) => {
  const code = generate(c, job, deps)
  if (prior) {
    assert.equal(prior.code, code)
    return fresh(c.id, code, timeout)
  }
  if (job.key === 'goal')
    return certify({ problem: c.id, sha256: sha(code), pins: versions, code }, timeout)
  const v = await proveHelper(
    original(c),
    { statement: job.statement, proof: job.proof, dependencies: [] },
    [],
    timeout,
  )
  if (
    !v.ok &&
    /heartbeat|timeout|unknown module|failed to import|out of memory|stack overflow|internal error/i.test(
      v.log,
    )
  )
    throw Error('Helper fault')
  return { ok: v.ok, log: v.log, code, worker: crypto.randomUUID(), receipt: v.ok ? v.lemma : null }
}
