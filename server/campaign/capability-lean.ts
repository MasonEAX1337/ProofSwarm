import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { contestWorker, contestWorkerHash, theoremNames } from '../mathlib.ts'
import { sha, versions } from '../../verifier/official/pins.ts'
import { escalationPanel } from '../../benchmarks/minif2f/escalation-panel.ts'
import { hash, type Task } from '../../benchmarks/minif2f/panel.ts'
import {
  boundedInspection,
  inspect,
  headers,
  DeclarationLimit,
} from '../../benchmarks/minif2f/verify.ts'
import { instrument, parseStates } from '../../benchmarks/minif2f/progress-probe.ts'
import { rank, shortlist, signatures, unknowns, checks, catalog } from '../workspace/references.ts'
import {
  allowance,
  decode,
  scalingTargets,
  selectHard,
  selectUnresolved,
  render,
  type IO,
  type Plan,
} from './capability.ts'
import { environment } from './manifest.ts'
import { writerProcess, SessionFault } from '../../benchmarks/minif2f/threads.ts'

// Only the outcome labels and the upstream statement reach the selector.
// Rebuild the labels from the old ledger. The writer never receives old scripts.
function archived(phase: 5 | 15 | 16) {
  const report = JSON.parse(
    execFileSync(process.execPath, ['benchmarks/minif2f/phase' + phase + '.ts', 'audit'], {
      encoding: 'utf8',
      timeout: 120000,
      maxBuffer: 4 * 1024 * 1024,
    }),
  )
  assert.equal(report.stop, 'complete')
  return report
}
function history() {
  const panel = escalationPanel()
  const audit = archived(5)
  assert.deepEqual(
    audit.rows.map((r: { target: string }) => r.target),
    panel.tasks.map((t) => t.statementHash),
  )
  return {
    tasks: panel.tasks,
    rows: audit.rows,
    digest: hash([panel.digest, audit.tip, audit.rows]),
  }
}
export function selection() {
  const { tasks, rows, digest } = history()
  return { target: selectHard(tasks, rows), history: digest }
}
export function prospectiveSelection() {
  const { tasks, rows, digest } = history()
  const retrieval = archived(15)
  const followup = archived(16)
  return {
    target: selectUnresolved(tasks, rows, retrieval.pairs, followup.rows),
    history: hash([digest, retrieval, followup]),
  }
}
export function prepare(tier: string): Plan {
  return { ...prospectiveSelection(), ...policy(), caps: allowance(tier) }
}
export function scalingPlans(): Plan[] {
  const { tasks, rows, digest } = history()
  const retrieval = archived(15),
    followup = archived(16)
  const base = policy(['server/campaign/scaling.ts', 'benchmarks/campaign/scaling.ts'])
  const evidence = hash([digest, retrieval, followup])
  return scalingTargets(tasks, rows, retrieval.pairs, followup.rows).map((target) => ({
    target,
    history: evidence,
    ...base,
    caps: allowance('standard'),
  }))
}
export function policy(extra: string[] = []) {
  const env = environment()
  assert.match(env.revision, /^[0-9a-f]{40}$/)
  assert.match(env.image, /^sha256:[0-9a-f]{64}$/)
  assert(env.cli.startsWith('codex-cli '))
  const inputs = [
    ...extra,
    'server/campaign/capability.ts',
    'server/campaign/capability-lean.ts',
    'benchmarks/campaign/capability.ts',
    'server/proofs.ts',
    'server/lemmas.ts',
    'server/mathlib.ts',
    'server/forecast/ledger.ts',
    'server/workspace/references.ts',
    ...[
      'verify.ts',
      'panel.ts',
      'escalation-panel.ts',
      'progress-probe.ts',
      'progress.lean',
      'threads.ts',
      'premises.lean',
    ].map((n) => 'benchmarks/minif2f/' + n),
  ]
  return {
    environment: env,
    policy: hash([versions, contestWorkerHash, ...inputs.map((p) => sha(readFileSync(p)))]),
  }
}

type Message = { severity: string; data: string; pos: { line: number; column: number } }
export const check: IO['check'] = async (code) => {
  const raw = await contestWorker(code, 180000)
  const base = { source: sha(code), worker: raw.worker }
  const messages: Message[] = raw.out
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
  const errors = messages.filter((m) => m.severity === 'error')
  const start = code.split('\n').findIndex((l) => l.startsWith('theorem candidate ')) + 1
  assert(start > 0)
  const diagnostic = errors
    .slice(0, 18)
    .map(
      (m) =>
        'Line ' +
        (m.pos.line - start) +
        ', column ' +
        Math.max(0, m.pos.column - 2) +
        ': ' +
        m.data.slice(0, 2600),
    )
    .join('\n')
    .slice(0, 12000)
  try {
    const v = boundedInspection(code, raw)
    if (v.ok) {
      assert(!errors.length && v.receipt.source === base.source)
      return { ...base, ok: true, log: v.log, errors: 0 }
    }
    assert(errors.length, 'No valid Lean rejection')
    return { ...base, ok: false, log: v.log, errors: errors.length, diagnostic }
  } catch (e) {
    if (!(e instanceof DeclarationLimit)) throw e
    return {
      ...base,
      ok: false,
      log: 'Declaration exceeded the bounded checker limit',
      errors: errors.length,
      diagnostic,
    }
  }
}

let inventory: string[] | undefined
export const diagnose: IO['diagnose'] = async (t, proof, queries, v) => {
  const source = instrument(t, proof)
  const raw = await contestWorker(source, 120000)
  // A parser error can make the optional tactic probe unavailable. Never
  // convert a partial diagnostic into accepted mathematics or a progress signal.
  let progress = null
  try {
    progress = parseStates(source, raw)[0] ?? null
  } catch (e) {
    if (raw.code !== 1 || !raw.out.includes('"severity":"error"')) throw e
  }
  return { progress, signatures: await lookup(t, queries, v.log) }
}

export async function lookup(t: Task, queries: string[], log: string) {
  const missing = [...new Set(unknowns(log))].slice(0, 3)
  const direct = [...new Set(queries)]
  const orders = missing.length
    ? rank(
        (inventory ??= catalog(await theoremNames())),
        missing.map((name) => ({ name, statement: t.statement })),
      )
    : []
  const all = [...new Set([...direct, ...orders.flat()])]
  if (!all.length) return []
  const types = signatures(all, await contestWorker(checks(all), 120000))
  return shortlist(all, types).map((x) => x.signature)
}

export async function controls(t: Task) {
  const source = headers([t])
  const raw = await contestWorker(source, 180000)
  const valid = inspect(source, 'panelReady', raw)
  assert(valid.ok)
  const deleted = await check(render(t, 'skip'))
  assert(!deleted.ok && deleted.log.includes('unsolved goals'))
  // A successful one-line automation would disqualify the input before spending.
  const baseline = await check(render(t, 'first | solve | aesop | solve | grind'))
  assert(
    !baseline.ok &&
      baseline.errors > 0 &&
      baseline.diagnostic &&
      !/unexpected token|unknown tactic/i.test(baseline.diagnostic),
  )
  return {
    calls: 0,
    target: t.statementHash,
    header: valid.receipt,
    worker: raw.worker,
    deleted,
    baseline,
  }
}

export function capabilityWriter(plan: Plan, admit?: () => void, parse: typeof decode = decode) {
  let writer: ReturnType<typeof writerProcess> | undefined
  const write: IO['write'] = async (prompt, reset) => {
    try {
      assert.deepEqual(environment(), plan.environment)
      if (reset) {
        writer?.close()
        writer = writerProcess('xhigh', 'tactics')
        await writer.open()
      }
      admit?.()
      assert(writer)
      const { response, cumulative: _, ...meta } = await writer.ask(prompt, 900000)
      return { ...meta, ...parse(response) }
    } catch (e) {
      return e instanceof SessionFault
        ? { usage: e.usage ?? undefined, fault: e.issue ?? 'provider' }
        : { fault: 'writer' }
    }
  }
  return { write, close: () => writer?.close() }
}
